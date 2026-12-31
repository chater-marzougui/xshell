// What the agent that leads a team asks for with `xshell-team` (src-tauri/src/team.rs), what it
// hears back, and when. useTeamWork.ts carries it out.
import { AGENTS } from "../agents";
import type { ProjectSettings, Tab } from "../types";
import { excerpt } from "./tabStatus";
import { folderName, STATE_LABEL, type MemberState } from "./team";

// A prompt on its way to a member. `fresh`: in a new conversation. `ok`: the user approved it.
// `now`: the user wants it sent whatever else holds it. `renewed`: its new conversation is there.
export interface Outgoing { id: string; to: string; name: string; text: string; fresh?: boolean; ok?: boolean; now?: boolean; renewed?: boolean }
// Orders are xshell's own words. Notes wait until there is an answer to go with: they are not worth a turn of the leader.
export interface Report { from: string; kind: "answer" | "note" | "order"; text: string }
export interface Work {
  ask?: boolean; // the user approves every prompt
  paused?: boolean;
  out: Outgoing[];
  reports: Report[];
  asked: string[]; // tabs whose last prompt came from the leader, not the user
  // The leader learns what exists; until the user confirms, agents are only asked. `before`: the
  // changed files of each project when it began, `changed`: projects where they are others now.
  handover?: { words: string; before: Record<string, string>; changed?: string[] };
  notes?: string; // the file with what it learned
  introduced?: string; // the leader's chat that was told how to lead
}
export const EMPTY: Work = { out: [], reports: [], asked: [] };

export interface Member { tab: Tab; handle: string; state: MemberState; unsent: boolean; unsaved: boolean }
export interface TeamView { name: string; members: Member[] }

const handleOf = (name: string) => name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "agent";

export const leaderOf = (tabs: Tab[], teamId: string) => tabs.find(t => t.leads && t.bundleId === teamId && !t.pinned && t.shellMode !== "raw");

export function membersOf(tabs: Tab[], teamId: string, projects: Record<string, ProjectSettings>): { tab: Tab; handle: string }[] {
  const taken = new Set<string>(), leader = leaderOf(tabs, teamId);
  return tabs.filter(t => (t.source?.team === teamId || (t.bundleId === teamId && !t.pinned)) && t.shellMode !== "raw" && t !== leader).sort((a, b) => Number(!!a.source) - Number(!!b.source)).map(tab => {
    const path = tab.projectPath ?? "";
    const base = handleOf(projects[path.toLowerCase()]?.customName || tab.projectName || folderName(path));
    let handle = base;
    for (let n = 2; taken.has(handle); n++) handle = `${base}-${n}`;
    taken.add(handle);
    return { tab, handle };
  });
}

export interface Hold { why: "waiting" | "starting" | "unsaved" | "ask" | "paused" | "working" | "unsent"; user: string; agent: string; now: boolean }
const HOLDS: Record<Hold["why"], [user: string, agent: string]> = {
  waiting: ["Waits until you have answered its question", "it asks the user something first"],
  starting: ["Waits until its agent runs", "its agent is not running. xshell starts it if it can; if it does not start, use: xshell-team open"],
  unsaved: ["Waits: you have an unsaved file in its tab", "the user has an unsaved file in its tab"],
  ask: ["Waits for your OK", "the user wants to approve each prompt"],
  paused: ["Waits: the team is paused", "the user has paused the team"],
  working: ["Waits until it is done", "it works on something"],
  unsent: ["Waits: you have unsent text in its tab", "the user has unsent text in its tab"],
};

// Why a prompt can't be typed in now. `now` in the result: the user can send it all the same.
export function hold(item: Outgoing, work: Work, { state, unsent, unsaved }: Member): Hold | null {
  const because = (why: Hold["why"], now: boolean): Hold => ({ why, user: HOLDS[why][0], agent: HOLDS[why][1], now });
  if (state === "waiting" || state === "starting") return because(state, false);
  if (item.fresh && unsaved) return because("unsaved", false);
  if (item.fresh && state === "working" && (item.now || item.ok || !work.ask)) return because("working", false);
  if (item.now) return null;
  if (work.ask && !item.ok) return because("ask", true);
  if (work.paused) return because("paused", true);
  if (state === "working") return because("working", true);
  return unsent ? because("unsent", true) : null;
}

export interface Io { lastWords: (tab: Tab, waiting: boolean) => Promise<string | null>; open: (tabId: string) => Promise<string> }
export interface Answered { ok: boolean; text: string; work: Work }

const LATER = "It is delivered by itself as soon as possible; don't send it again.";

export async function answerRequest(request: { command: string; agent: string; text: string }, work: Work, team: TeamView, io: Io): Promise<Answered> {
  const { command, agent, text } = request;
  const no = (why: string): Answered => ({ ok: false, text: why, work });
  if (command === "list") return { ok: true, text: await list(work, team, io), work };
  const names = [...new Set(agent.split(",").map(n => n.trim()).filter(Boolean).map(handleOf))];
  if (names.length > 1) {
    if (command !== "send" && command !== "new") return no(`"${command}" takes one agent.`);
    const missing = names.find(n => !team.members.some(m => m.handle === n));
    if (missing) return answerRequest({ ...request, agent: missing }, work, team, io); // says so; nobody gets it
    let all: Answered = { ok: true, text: "", work };
    for (const name of names) {
      const one = await answerRequest({ ...request, agent: name }, all.work, team, io);
      all = { ok: all.ok && one.ok, text: [all.text, one.text].filter(Boolean).join("\n"), work: one.work };
    }
    return all;
  }
  const member = team.members.find(m => m.handle === handleOf(agent));
  if (!member) return no(`There is no agent "${agent}" in your team. ${team.members.length ? `There are: ${team.members.map(m => m.handle).join(", ")}` : "It has no agents yet; the user adds them in the team panel."}`);
  const { handle, tab, state } = member;
  if (command === "new" && work.handover) return no("During the handover agents keep their chats: you need what they know. Ask with: xshell-team send");
  if (command === "send" || command === "new") {
    const item: Outgoing = { id: crypto.randomUUID(), to: tab.id, name: handle, text, ...(command === "new" && { fresh: true }) };
    const earlier = work.out.some(o => o.to === tab.id);
    const why = earlier ? "an earlier prompt waits" : hold(item, work, member)?.agent;
    const next = { ...work, out: [...work.out, item] };
    if (why) return { ok: true, text: `Held for ${handle}: ${why}. ${LATER}`, work: next };
    if (tab.agent === "cursor" || tab.agent === "antigravity") return { ok: true, text: `Sent to ${handle}. xshell can't read what this agent answers: ask the user.`, work: next };
    const sent = command === "send" ? `Sent to ${handle}.` : `${handle} gets a new conversation${text ? ", then your prompt" : ""}.`;
    return { ok: true, text: `${sent}${text ? " Its answer comes to you as a message: don't wait for it." : ""}`, work: next };
  }
  if (command === "read") {
    const said = await io.lastWords(tab, state === "waiting");
    if (state === "waiting") return { ok: true, text: `${handle} asks the user something. Only the user answers.\n\n${said ?? "(The question can't be read.)"}`, work };
    return { ok: true, text: said ?? `There is no answer from ${handle}: ${state === "working" ? "it works" : "it has not said anything since its last prompt"}.`, work };
  }
  if (command === "open") return state === "starting" ? { ok: true, text: await io.open(tab.id), work } : { ok: true, text: `${handle} is running already.`, work };
  return no(`There is no "${command}". See: xshell-team help`);
}

async function list(work: Work, { name, members }: TeamView, io: Io): Promise<string> {
  if (!members.length) return `Team "${name}" has no agents yet. The user adds them in the team panel.`;
  const rows = await Promise.all(members.map(async ({ tab, handle, state }) => {
    const said = state === "working" ? null : excerpt(await io.lastWords(tab, state === "waiting") ?? "");
    const held = work.out.filter(o => o.to === tab.id);
    return [`${handle}: ${tab.asleep ? "Asleep, a prompt wakes it" : STATE_LABEL[state === "done" ? "ready" : state]} (${AGENTS[tab.agent || "claude"].label}, ${tab.projectPath}${tab.source ? `, older chat "${tab.title}"${tab.source.last ? `, last used ${tab.source.last.slice(0, 10)}` : ""}, only for questions` : ""})`,
      ...(said ? [`  ${state === "waiting" ? "Asks the user" : "Last said"}: ${said}`] : []),
      ...held.map(o => `  Held${o.fresh ? ", in a new conversation" : ""}${o.text && `, begins with: ${o.text.trim().slice(0, 160).replace(/\s+/g, " ")}`}`)].join("\n");
  }));
  return [`Team "${name}"`, ...(work.handover ? ["This is the handover: agents are only asked, they do no work yet."] : []), ...(work.paused ? ["The user has paused the team: prompts are held."] : []), ...(work.ask ? ["The user approves each prompt before it is sent."] : []), "", ...rows].join("\n");
}

const add = (work: Work, report: Report): Work => ({
  ...work, reports: [...work.reports.filter(r => report.kind !== "note" || r.kind !== "note" || r.from !== report.from), report],
});

// A member ended its turn. `ended`: its program too.
export function finished(work: Work, tabId: string, name: string, said: string | null, ended: boolean): Work {
  const text = said?.trim();
  if (work.asked.includes(tabId)) return add(work, { from: name, kind: "answer", text: text || (ended ? "(Its agent is not running any more, and gave no answer.)" : "(It stopped without an answer. The user may have stopped it.)") });
  return text ? add(work, { from: name, kind: "note", text: `the user talked to it directly. It ended with: ${excerpt(text)}` }) : work;
}

// The user wrote to a member themselves.
export const talked = (work: Work, tabId: string): Work => work.asked.includes(tabId) ? { ...work, asked: work.asked.filter(id => id !== tabId) } : work;

export const dropped = (work: Work, id: string): Work => {
  const item = work.out.find(o => o.id === id);
  if (!item) return work;
  return add({ ...work, out: work.out.filter(o => o !== item) }, { from: item.name, kind: "answer", text: `(The user did not want this prompt sent: ${excerpt(item.text) || "a new conversation"})` });
};

export function leftTeam(work: Work, here: string[]): Work {
  const lost = work.out.filter(o => !here.includes(o.to));
  if (!lost.length && work.asked.every(id => here.includes(id))) return work;
  const next = { ...work, out: work.out.filter(o => here.includes(o.to)), asked: work.asked.filter(id => here.includes(id)) };
  return lost.reduce((w, o) => add(w, { from: o.name, kind: "answer", text: `(It left the team, so this was not sent: ${excerpt(o.text) || "a new conversation"})` }), next);
}

export const moved = (work: Work, from: string, to: string): Work => work.asked.includes(from) || work.out.some(o => o.to === from)
  ? { ...work, asked: work.asked.map(id => id === from ? to : id), out: work.out.map(o => o.to === from ? { ...o, to } : o) } : work;

// ── What is typed into the tabs ─────────────────────────────────────

const LONGEST = 12_000; // of one answer; the rest can be read

export const promptText = (team: string, text: string, asking = false) => asking
  ? `[Team "${team}"] A question from the team's orchestrator, an agent the user put in charge of taking over this work. The user did not type it. Answer from what you know of this chat, and say what you are not sure of. You may read files. Change nothing: no files, no git, no installs, and start no work.\n\n${text}`
  : `[Team "${team}"] This comes from the team's orchestrator, an agent the user put in charge of handing out work. The user did not type it.\n\n${text}`;

export function reportText(team: string, reports: Report[]): string {
  const answers = reports.filter(r => r.kind === "answer").map(({ from, text }) => {
    const safe = text.replace(/<(\/?)answer\b/gi, "($1answer");
    const cut = safe.length > LONGEST ? `${safe.slice(0, LONGEST)}\n(Cut here. All of it: xshell-team read ${from})` : safe;
    return `<answer from="${from}">\n${cut}\n</answer>`;
  });
  const notes = reports.filter(r => r.kind === "note").map(r => `- ${r.from}: ${r.text}`);
  const orders = reports.filter(r => r.kind === "order").map(r => r.text);
  if (!answers.length && !notes.length) return orders.join("\n\n");
  return [...orders, `[Team "${team}"] From xshell, not typed by the user. ${!answers.length ? "News of your agents" : answers.length > 1 ? "Your agents answer" : "Your agent answers"}:`, ...answers, ...(notes.length ? [`Also:\n${notes.join("\n")}`] : [])].join("\n\n");
}

export const introText = (team: string, notes?: string) =>
  `[Team "${team}"] The user made you the orchestrator of this team of agents, one per project, which you reach with the command xshell-team. Run \`xshell-team help\` and \`xshell-team list\` now. Then tell the user in a sentence or two that you are ready. Hand out no work before the user asks for some.${notes ? ` The team's notes tell what exists and how the user works: read ${notes} first, if it is there, and keep it up to date when something important changes.` : ""}`;

// ── The handover ────────────────────────────────────────────────────

export const handoverText = (team: string, { words }: NonNullable<Work["handover"]>, notes: string) =>
  `[Team "${team}"] The handover, from xshell. The user wants you to take over work that exists already, and first to understand it. Until the user presses "Take over" in the team panel, agents are only asked: xshell tells them to change nothing.

What the user says about it:
<user>
${words.trim().replace(/<(\/?)user\b/gi, "($1user") || "(Nothing.)"}
</user>

1. Run \`xshell-team list\`. An "older chat" is there only to be asked, and is gone after the handover.
2. Ask every agent what you need (one question can go to several: \`xshell-team send a,b,c\`): the goal, what is done, what is open, what was decided and why, known problems, what depends on another project, and how the user likes to work (tests, commits, reports, language). Ask again until you understand. A chat knows only the state from when it was last used, so newer ones count more. Where an agent and the user differ, the user is right.
3. Write what you learned to ${notes}. If the file exists, bring it up to date. Per project: goal, state, open work, decisions, known problems. Then what depends on what between projects, and the user's preferences. Mark each point with where it comes from: "user", or the agent's name and the date of its chat. Mark what is a guess. No passwords, keys or personal data.
4. Then give the user a short summary and the questions only they can answer, and put their answers in the notes. Tell them they can also edit the file, and to press "Take over" when it is right. Hand out no work before that.`;

export function beginHandover(work: Work, team: string, folder: string, words: string, before: Record<string, string>): Work {
  const slash = folder.includes("\\") ? "\\" : "/";
  // .agents: every agent may write there, while Claude Code asks before it changes .claude.
  const notes = work.notes ?? [folder.replace(/[\\/]+$/, ""), ".agents", `team-notes-${handleOf(team)}.md`].join(slash);
  const handover = { words, before };
  return { ...work, handover, notes, out: [], asked: [], reports: [{ from: "", kind: "order", text: handoverText(team, handover, notes) }] };
}

// `done`: the user confirmed the notes. Otherwise they stopped it.
export function endHandover(work: Work, team: string, done: boolean): Work {
  const text = done
    ? `[Team "${team}"] From xshell: the user pressed "Take over", so the handover is done. Read ${work.notes} again, as the user may have changed it, and keep it up to date from now on. Older chats are gone from the team. What you send from now on is work, and the agents may change things. Tell the user in a few sentences what you would do first, and wait for their word.`
    : `[Team "${team}"] From xshell: the user stopped the handover. Older chats are gone from the team. Ask the agents nothing more about it, and wait for the user.`;
  return { ...work, handover: undefined, out: [], asked: [], reports: [...work.reports.filter(r => r.kind !== "order"), { from: "", kind: "order", text }] };
}
