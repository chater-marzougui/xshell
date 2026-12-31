import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { load } from "@tauri-apps/plugin-store";
import type { Bundle } from "../lib/bundles";
import { acceptsText, hasUnsent, isOpen, onTalk, sendPrompt } from "../lib/prompting";
import type { TabStatus } from "../lib/tabStatus";
import { memberState, type MemberState } from "../lib/team";
import { answerRequest, beginHandover, dropped, EMPTY, endHandover, finished, handoverText, hold, introText, leaderOf, leftTeam, membersOf, moved, promptText, reportText, talked, type Member, type Outgoing, type Work } from "../lib/teamWork";
import { fill, record, renamed, unread, type Message, type Party } from "../lib/teamLog";
import type { GitStatus, ProjectSettings, Tab } from "../types";

const TICK_MS = 500;
const SEEN_MS = 5_000; // by then an agent that got a prompt has been seen at work (every 1.5 s), or was done sooner
const OFF_MS = 5_000; // a tab without a program for so long is not just starting
const KEY = "team_work";
const LOG_KEY = "messages";
const logStore = () => load("team-messages.json", { defaults: {}, autoSave: true });
const store = () => load("settings.json", { defaults: {}, autoSave: true });

interface Options {
  ready: boolean; // the tabs of the last time are back
  tabs: Tab[];
  bundles: Bundle[];
  tabStatus: Record<string, TabStatus>;
  reporting: Set<string>;
  projects: Record<string, ProjectSettings>;
  unsaved: (tabId: string) => boolean;
  // A new tab in the place of this one, with the same chat or a new one. Returns its id.
  replace: (tabId: string, keepChat: boolean) => string | null;
}

export interface Held { why: string; now: boolean } // `now`: the user can overrule it
export interface TeamWork {
  messages: Record<string, Message[]>; // by team
  work: Record<string, Work>; // by team
  holds: Record<string, Held>; // why a prompt waits, by its id, and the answers for a leader, by team
  heard: number; // goes up when an agent's answer was read
  set: (team: string, change: Pick<Work, "ask" | "paused">) => void;
  release: (team: string, id: string) => void; // sends a held prompt
  drop: (team: string, id: string) => void;
  report: (team: string) => void; // gives the leader its answers now
  moved: (from: string, to: string) => void;
  handover: (team: string, words: string) => Promise<void>; // `words`: what the user says exists
  endHandover: (team: string, done: boolean) => void;
}

// The changed files of a project, without the notes.
const changedFiles = async (cwd: string, notes?: string) => {
  const file = (notes ?? "").replace(/\\/g, "/");
  const { files, ahead } = await invoke<GitStatus>("get_git_status", { cwd });
  return JSON.stringify([ahead, files.filter(f => !(f.path.endsWith("/") ? file.includes(`/${f.path}`) : file.endsWith(`/${f.path}`)))]);
};

// Carries prompts from the agent that leads a team to the others, and their answers back.
export function useTeamWork(options: Options): TeamWork {
  const { ready, tabs, bundles, tabStatus, reporting } = options;
  const [work, setWork] = useState<Record<string, Work>>({});
  const [holds, setHolds] = useState<Record<string, Held>>({});
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const messagesRef = useRef(messages);
  const [heard, setHeard] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const workRef = useRef(work);
  const latest = useRef(options);
  latest.current = options;
  const turn = useRef(new Set<string>()); // agents in a turn
  const sentAt = useRef(new Map<string, number>()); // prompted, not seen at work yet
  const asking = useRef(new Map<string, TabStatus | undefined>()); // the last state of each member
  const reading = useRef(new Set<string>()); // their answer is being read
  const offSince = useRef(new Map<string, number>());
  const started = useRef(new Set<string>());
  const coming = useRef(new Set<string>()); // tabs made here that the page does not list yet
  const known = useRef(new Set<string>());
  const now = useRef(new Set<string>()); // teams whose leader gets its answers whatever it does

  const change = useCallback((team: string, update: (work: Work) => Work) => {
    const was = workRef.current[team] ?? EMPTY, next = update(was);
    if (next === was) return;
    workRef.current = { ...workRef.current, [team]: next };
    setWork(workRef.current);
    store().then(s => s.set(KEY, workRef.current)).catch(() => {});
  }, []);

  const keepMessages = useCallback((next: Record<string, Message[]>) => {
    messagesRef.current = next;
    setMessages(next);
    logStore().then(s => s.set(LOG_KEY, messagesRef.current)).catch(() => {});
  }, []);
  const relog = useCallback((team: string, update: (log: Message[]) => Message[]) => {
    const was = messagesRef.current[team] ?? [], next = update(was);
    if (next !== was) keepMessages({ ...messagesRef.current, [team]: next });
  }, [keepMessages]);
  const say = useCallback((team: string, from: Party, to: Party, name: string, text: string) => relog(team, log => record(log, { at: Date.now(), from, to, name, text })), [relog]);

  useEffect(() => {
    const work = store().then(s => s.get<Record<string, Work>>(KEY)).then(saved => {
      if (saved && typeof saved === "object") { workRef.current = { ...saved, ...workRef.current }; setWork(workRef.current); }
    }).catch(() => {});
    const log = logStore().then(s => s.get<Record<string, Message[]>>(LOG_KEY)).then(saved => {
      if (saved && typeof saved === "object") { messagesRef.current = { ...saved, ...messagesRef.current }; setMessages(messagesRef.current); }
    }).catch(() => {});
    Promise.all([work, log]).then(() => setLoaded(true));
  }, []);

  const teams = () => latest.current.bundles.flatMap(({ id, name, team }) => {
    const leader = team && leaderOf(latest.current.tabs, id);
    return leader ? [{ id, name, leader, members: membersOf(latest.current.tabs, id, latest.current.projects) }] : [];
  });
  const lastWords = (tab: Tab, waiting: boolean) =>
    invoke<string | null>("last_words", { agent: tab.agent || "claude", sessionId: tab.sessionId ?? "", projectPath: tab.projectPath ?? "", waiting }).catch(() => null);
  const stateOf = (tab: Tab): MemberState => {
    if (tab.agent === "opencode" && !acceptsText(tab.id)) return "starting";
    const state = memberState(tab, latest.current.tabStatus[tab.id], latest.current.reporting.has(tab.id));
    return (state === "ready" || state === "done") && (sentAt.current.has(tab.id) || reading.current.has(tab.id)) ? "working" : state;
  };
  const memberOf = ({ tab, handle }: { tab: Tab; handle: string }): Member => ({ tab, handle, state: stateOf(tab), unsent: hasUnsent(tab.id), unsaved: latest.current.unsaved(tab.id) });

  // What the user typed in a tab, before the answer to it is added.
  const readTyped = useCallback(async (team: string, party: Party, tab: Tab) => {
    if (!unread(messagesRef.current[team] ?? [], party)) return;
    const text = await invoke<string | null>("last_prompt", { agent: tab.agent || "claude", sessionId: tab.sessionId ?? "", projectPath: tab.projectPath ?? "" }).catch(() => null);
    relog(team, log => fill(log, party, text));
  }, [relog]);
  const leaderDone = useCallback((team: string, tab: Tab) => {
    readTyped(team, "lead", tab).then(() => lastWords(tab, false)).then(said => { if (said?.trim()) say(team, "lead", "you", "", said); });
  }, [readTyped, say]);

  const finish = useCallback((team: string, tab: Tab, handle: string, ended: boolean) => {
    reading.current.add(tab.id);
    readTyped(team, tab.id, tab).then(() => lastWords(tab, false)).then(said => {
      if (said?.trim()) say(team, tab.id, (workRef.current[team] ?? EMPTY).asked.includes(tab.id) ? "lead" : "you", handle, said);
      change(team, w => finished(w, tab.id, handle, said, ended));
    }).finally(() => { reading.current.delete(tab.id); setHeard(n => n + 1); });
  }, [change, readTyped, say]);

  // An agent at work, and at its end.
  useEffect(() => {
    if (!ready || !loaded) return;
    for (const { id, leader, members } of teams()) {
      if (["working", "waiting"].includes(tabStatus[leader.id])) { sentAt.current.delete(leader.id); turn.current.add(leader.id); }
      else if (turn.current.delete(leader.id)) leaderDone(id, leader);
      for (const { tab, handle } of members) {
        const status = tabStatus[tab.id];
        if (status === "working" || status === "waiting") {
          sentAt.current.delete(tab.id);
          turn.current.add(tab.id);
          if (status === "waiting" && asking.current.get(tab.id) !== status) lastWords(tab, true).then(asks => { if (asks) say(id, tab.id, "you", handle, asks); });
        } else if (turn.current.delete(tab.id)) {
          finish(id, tab, handle, !reporting.has(tab.id));
        }
        asking.current.set(tab.id, status);
      }
    }
  }, [tabStatus, reporting, tabs, bundles, ready, loaded, change, finish, leaderDone, say]);

  useEffect(() => onTalk((tabId, text) => {
    for (const t of teams()) {
      const member = t.members.find(m => m.tab.id === tabId);
      if (!member && t.leader.id !== tabId) continue;
      sentAt.current.set(tabId, Date.now());
      say(t.id, "you", member ? tabId : "lead", member?.handle ?? "", text ?? "");
      if (member) change(t.id, w => talked(w, tabId));
    }
  }), [change, say]);

  // An agent that was only asked something changed its project, or the user did.
  useEffect(() => {
    for (const { id, members } of teams()) {
      const { handover, notes } = workRef.current[id] ?? EMPTY;
      if (!handover) continue;
      const paths = [...new Set(members.flatMap(m => m.tab.projectPath || []))].filter(path => path in handover.before);
      Promise.all(paths.map(async path => await changedFiles(path, notes) === handover.before[path] ? [] : [path])).then(found => {
        const changed = found.flat();
        change(id, w => w.handover && JSON.stringify(w.handover.changed ?? []) !== JSON.stringify(changed) ? { ...w, handover: { ...w.handover, changed } } : w);
      }).catch(() => {});
    }
  }, [heard, change]);

  // `open` and prompts for agents that are not running.
  const start = useCallback((tabId: string) => {
    const next = latest.current.replace(tabId, true);
    if (!next) return;
    started.current.add(next);
    coming.current.add(next);
    for (const id of Object.keys(workRef.current)) change(id, w => moved(w, tabId, next));
    for (const id of Object.keys(messagesRef.current)) relog(id, log => renamed(log, tabId, next));
  }, [change, relog]);

  const deliver = async (team: { id: string; name: string }, item: Outgoing, tab: Tab) => {
    const without = (w: Work) => ({ ...w, out: w.out.filter(o => o.id !== item.id) });
    if (item.fresh) {
      const next = latest.current.replace(tab.id, false);
      if (!next) return;
      started.current.add(next);
      coming.current.add(next);
      change(team.id, w => moved(item.text ? { ...w, out: w.out.map(o => o.id === item.id ? { ...o, fresh: undefined, renewed: true, ok: true } : o) } : without(w), tab.id, next));
      relog(team.id, log => renamed(log, tab.id, next));
      if (!item.text) say(team.id, "lead", next, item.name, "New conversation");
      return;
    }
    const result = await sendPrompt(tab.id, promptText(team.name, item.text, !!workRef.current[team.id]?.handover), item.now);
    if (result === "sent") { sentAt.current.set(tab.id, Date.now()); say(team.id, "lead", tab.id, item.name, item.renewed ? `New conversation: ${item.text}` : item.text); change(team.id, w => ({ ...without(w), asked: [...w.asked.filter(id => id !== tab.id), tab.id] })); }
    else if (result === "empty") change(team.id, without);
  };

  const tick = async () => {
    const all = teams();
    for (const { id } of latest.current.bundles) known.current.add(id);
    const gone = Object.keys(workRef.current).filter(id => known.current.has(id) && !latest.current.bundles.some(b => b.id === id));
    const silent = Object.keys(messagesRef.current).filter(id => known.current.has(id) && !latest.current.bundles.some(b => b.id === id));
    if (silent.length) keepMessages(Object.fromEntries(Object.entries(messagesRef.current).filter(([id]) => !silent.includes(id))));
    if (gone.length) { workRef.current = Object.fromEntries(Object.entries(workRef.current).filter(([id]) => !gone.includes(id))); setWork(workRef.current); store().then(s => s.set(KEY, workRef.current)).catch(() => {}); }
    for (const { id } of latest.current.tabs) coming.current.delete(id);
    for (const t of all) change(t.id, w => leftTeam(w, [...t.members.map(m => m.tab.id), ...coming.current]));

    if (all.length) for (const { tab, id, ...request } of await invoke<{ tab: string; id: string; command: string; agent: string; text: string }[]>("take_team_requests") ?? []) {
      const team = all.find(t => t.leader.id === tab);
      const answer = (ok: boolean, text: string) => invoke("answer_team_request", { tab, id, ok, text }).catch(() => {});
      if (!team) { await answer(false, "This tab leads no team. The user chooses its orchestrator with Add in the team panel."); continue; }
      const was = workRef.current[team.id] ?? EMPTY;
      const { ok, text, work: next } = await answerRequest(request, was, { name: team.name, members: team.members.map(memberOf) }, {
        lastWords,
        open: async tabId => {
          if (await invoke<boolean>("terminal_is_busy", { id: tabId }).catch(() => false)) return "It is starting, or asks the user something in its tab.";
          start(tabId);
          return "Started. It goes on with its chat.";
        },
      });
      // Only prompts are added; other things may have changed since.
      change(team.id, w => next === was ? w : { ...w, out: [...w.out, ...next.out.filter(o => !was.out.includes(o))] });
      await answer(ok, text);
    }

    const why: Record<string, Held> = {};
    for (const team of teams()) {
      const { leader, members } = team;
      for (const tab of [leader, ...members.map(m => m.tab)]) {
        if (Date.now() - (sentAt.current.get(tab.id) ?? Infinity) < SEEN_MS || !sentAt.current.has(tab.id)) continue;
        sentAt.current.delete(tab.id);
        const m = members.find(m => m.tab === tab);
        if (!latest.current.reporting.has(tab.id)) continue;
        if (m) finish(team.id, tab, m.handle, false); else leaderDone(team.id, tab);
      }
      // After a restart nothing happens before the user goes on with the leader.
      const led = stateOf(leader) !== "starting";
      for (const m of members) {
        if (isOpen(m.tab.id)) started.current.delete(m.tab.id); // it may be put to sleep, and is started again then
        const items = (workRef.current[team.id] ?? EMPTY).out.filter(o => o.to === m.tab.id);
        if (!items.length) continue;
        const member = memberOf(m), held = hold(items[0], workRef.current[team.id], member);
        for (const later of items.slice(1)) why[later.id] = { why: "Waits for the one before", now: false };
        if (held) why[items[0].id] = { why: held.user, now: held.now };
        else if (!led) why[items[0].id] = { why: "Waits until the orchestrator runs", now: false };
        else await deliver(team, items[0], m.tab);
        if (led && held?.why === "starting" && !isOpen(m.tab.id) && !started.current.has(m.tab.id)) {
          const since = offSince.current.get(m.tab.id) ?? Date.now();
          offSince.current.set(m.tab.id, since);
          if (Date.now() - since >= OFF_MS) start(m.tab.id);
        } else offSince.current.delete(m.tab.id);
      }

      // opencode has no chat before the first message.
      const before = `tab:${leader.id}`, chat = leader.sessionId ?? before;
      if (leader.sessionId && workRef.current[team.id]?.introduced === before) change(team.id, w => ({ ...w, introduced: chat }));
      const { introduced, reports, paused, handover, notes } = workRef.current[team.id] ?? EMPTY;
      const intro = introduced !== chat, answers = reports.some(r => r.kind !== "note");
      if (!intro && !answers) continue;
      const state = stateOf(leader), forced = now.current.has(team.id);
      const held = state === "starting" ? "it is not running" : state === "waiting" ? "it asks you something" : forced ? null
        : paused ? "the team is paused" : state === "working" ? "it works" : hasUnsent(leader.id) ? "you have unsent text in its tab" : null;
      if (held) { if (answers) why[team.id] = { why: held, now: state !== "starting" && state !== "waiting" }; continue; }
      now.current.delete(team.id);
      const waiting = members.filter(m => stateOf(m.tab) === "waiting").map(m => ({ from: m.handle, kind: "note" as const, text: "it waits for the user to answer a question." }));
      const text = [...(intro ? [introText(team.name, notes)] : []), ...(intro && handover && !reports.some(r => r.kind === "order") ? [handoverText(team.name, handover, notes!)] : []), ...(answers ? [reportText(team.name, [...reports, ...waiting])] : [])].join("\n\n");
      if (await sendPrompt(leader.id, text, forced) !== "sent") continue;
      sentAt.current.set(leader.id, Date.now());
      change(team.id, w => ({ ...w, introduced: chat, reports: answers ? w.reports.filter(r => !reports.includes(r)) : w.reports }));
    }
    setHolds(was => JSON.stringify(was) === JSON.stringify(why) ? was : why);
  };
  const tickRef = useRef(tick);
  tickRef.current = tick;

  const led = ready && loaded && bundles.some(b => b.team && leaderOf(tabs, b.id));
  useEffect(() => {
    if (!led) return;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await tickRef.current(); } catch { /* the next one may do */ } finally { busy = false; }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [led]);

  return {
    work, holds, heard, messages,
    set: (team, more) => change(team, w => ({ ...w, ...more })),
    release: (team, id) => change(team, w => ({ ...w, out: w.out.map(o => o.id !== id ? o : w.ask && !o.ok ? { ...o, ok: true } : { ...o, ok: true, now: true }) })),
    drop: (team, id) => change(team, w => dropped(w, id)),
    report: team => { now.current.add(team); },
    handover: async (team, words) => {
      const found = teams().find(t => t.id === team);
      if (!found) return;
      const before: Record<string, string> = {};
      await Promise.all(found.members.map(async ({ tab: { projectPath: path } }) => { if (path) try { before[path] = await changedFiles(path); } catch { /* not compared */ } }));
      say(team, "you", "lead", "", `Hand over: ${words.trim() || "take over what exists"}`);
      change(team, w => beginHandover(w, found.name, found.leader.projectPath ?? "", words, before));
    },
    endHandover: (team, done) => { say(team, "you", "lead", "", done ? "Take over" : "Stop the handover"); change(team, w => w.handover ? endHandover(w, latest.current.bundles.find(b => b.id === team)?.name ?? "", done) : w); },
    moved: (from, to) => { coming.current.add(to); for (const id of Object.keys(workRef.current)) change(id, w => moved(w, from, to)); for (const id of Object.keys(messagesRef.current)) relog(id, log => renamed(log, from, to)); },
  };
}
