import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import { useDragReorder } from "../../hooks/useDragReorder";
import type { Bundle } from "../../lib/bundles";
import { hasUnsent, interrupt, onTalk, sendPrompt, userTalked } from "../../lib/prompting";
import { excerpt, type TabStatus } from "../../lib/tabStatus";
import { folderName, memberState, STATE_LABEL } from "../../lib/team";
import { EMPTY, type Outgoing } from "../../lib/teamWork";
import type { Held as Hold, TeamWork } from "../../hooks/useTeamWork";
import type { ProjectSettings, Tab } from "../../types";
import { StatusDot, tabLook } from "../TabBar";
import { NO_MESSAGES } from "../../lib/teamLog";
import { FlowOverview } from "./TeamFlow";
import "../../styles/team.css";

interface Props {
  team: Bundle;
  members: Tab[];
  tabStatus: Record<string, TabStatus>;
  reporting: Set<string>; // tabs whose agent has told its state
  projectIcons: Record<string, ProjectSettings>;
  activeTabId: string;
  leader?: Tab;
  teamWork: TeamWork;
  onOpen: (tabId: string) => void;
  onRenew: (tabId: string) => void;
  onHandover: () => void;
  onNotes: () => Promise<boolean>; // false: they are not written yet
  onEndHandover: (done: boolean) => void;
  onAdd: () => void;
  onHide: () => void;
  flowShown?: boolean;
  onFlow?: () => void; // shows all messages, or the terminal again
  onReorder: (tabIds: string[]) => void;
}

// Its place in the list, when it can be dragged to another.
interface Drag { idx: number; dragged: boolean; line?: "before" | "after"; onDown: (e: React.PointerEvent) => void }

const SHORT_TURN_MS = 5_000; // one that is over before it was seen at work
const UNSENT = "You have unsent text in its tab.";

function Member({ tab, status, reports, projectIcons, active, onOpen, onRenew, drag, only, heard, role, children }: { drag?: Drag; only?: boolean; heard: number; role?: string; children?: ReactNode; tab: Tab; status?: TabStatus; reports: boolean; projectIcons: Record<string, ProjectSettings>; active: boolean; onOpen: () => void; onRenew: () => void }) {
  const state = memberState(tab, status, reports);
  const { title: chat, subtitle: project, icon } = tabLook(tab, projectIcons);
  const [title, subtitle] = project ? [project, chat] : [chat]; // chats are often named after what another project asked
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; retry?: boolean } | null>(null);

  // What it last said, or asks. While it works there is nothing new to read.
  const agent = tab.agent || "claude", sessionId = tab.sessionId ?? "", projectPath = tab.projectPath ?? "";
  const working = status === "working", waiting = status === "waiting";
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = onTalk(id => { if (id === tab.id) { clearTimeout(timer); timer = setTimeout(() => setAgain(n => n + 1), SHORT_TURN_MS); } });
    return () => { stop(); clearTimeout(timer); };
  }, [tab.id]);
  useEffect(() => {
    if (working) return;
    let current = true;
    invoke<string | null>("last_words", { agent, sessionId, projectPath, waiting }).then(words => { if (current) setSaid(words); }).catch(() => {});
    return () => { current = false; };
  }, [agent, sessionId, projectPath, working, waiting, heard, again]);

  const send = async (anyway = false) => {
    if (!text.trim()) return;
    setProblem(null);
    const result = await sendPrompt(tab.id, text, anyway).catch(() => "closed" as const);
    if (result === "sent") { userTalked(tab.id, text.trim()); setSent(text.trim()); setText(""); }
    else if (result === "unsent") setProblem({ text: UNSENT, retry: true });
    else if (result === "closed") setProblem({ text: tab.asleep ? "This agent is asleep. Open its tab to wake it." : "This agent is not running. Open its tab to start it." });
  };
  const renew = () => { if (hasUnsent(tab.id)) setProblem({ text: UNSENT }); else onRenew(); };
  const last = working && sent ? `You: ${sent}` : excerpt(said ?? "");

  return (
    <section className={`team-member ${state === "waiting" ? "hot" : ""} ${active ? "active" : ""} ${drag?.dragged ? "team-dragging" : ""}`} aria-label={title} data-idx={drag?.idx}>
      {drag?.line && <div className={`team-drop-line team-drop-${drag.line}`} />}
      <div className={`team-top ${drag ? "movable" : ""}`} onPointerDown={drag?.onDown}>
      <div className="team-row">
        {icon}
        <button className="team-title truncate" title={`Open ${title}`} onClick={onOpen}>{title}</button>
        <StatusDot status={status} of={tab.id} />
        <span className={`team-state ${state}`}>{tab.asleep ? "Asleep" : STATE_LABEL[state]}</span>
      </div>
      {(subtitle || role) && <div className="team-project">{role && <strong>{role}</strong>}{subtitle}</div>}
      </div>
      <div className="team-last">{last || (tab.asleep ? "Open its tab to wake it." : state === "starting" ? "Open its tab: it may still be starting, or ask something first." : "Nothing said yet.")}</div>
      {children}
      <div className="team-acts">
        <button className={`btn ${state === "waiting" ? "btn-primary" : ""}`} onClick={onOpen}>{state === "waiting" ? "Answer" : "Open tab"}</button>
        {working && (agent === "claude" || agent === "codex") && <button className="btn" onClick={() => interrupt(tab.id)}>Stop</button>}
        {!only && !working && !waiting && state !== "starting" && <button className="btn" onClick={renew}>New conversation</button>}
      </div>
      {state !== "waiting" && state !== "starting" && (
        <textarea rows={1} aria-label={`Message to ${title}`} placeholder="Write to this agent" value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      )}
      {problem && (
        <div className="team-problem" role="alert">{problem.text}
          {problem.retry && <button className="btn" onClick={() => send(true)}>Send anyway</button>}
        </div>
      )}
    </section>
  );
}

// A prompt of the orchestrator that waits.
function Held({ item, held: { why, now }, approve, onSend, onDrop }: { item: Outgoing; held: Hold; approve: boolean; onSend: () => void; onDrop: () => void }) {
  const [whole, setWhole] = useState(false);
  return (
    <div className="team-held">
      <button className={`team-held-text ${whole ? "whole" : ""}`} aria-expanded={whole} title={whole ? "Show less" : "Show all of it"} onClick={() => setWhole(w => !w)}>
        {item.fresh && <em>New conversation{item.text && ", then: "}</em>}{item.text}
      </button>
      <div className="team-held-why">{why}
        {now && <button className="btn" onClick={onSend}>{approve ? "Send" : "Send now"}</button>}
        <button className="btn" onClick={onDrop}>Drop</button>
      </div>
    </div>
  );
}

// Beside the terminals of a team: its agents, what they do, and a place to write to each.
export function TeamPanel({ team, members, tabStatus, reporting, projectIcons, activeTabId, leader, teamWork, onOpen, onRenew, onHandover, onNotes, onEndHandover, onAdd, onHide, onReorder, flowShown = false, onFlow = () => {} }: Props) {
  const work = teamWork.work[team.id] ?? EMPTY;
  const [noNotes, setNoNotes] = useState(false);
  const { handover, notes } = work, held = teamWork.holds[team.id];
  const agents = members.filter(t => t.shellMode !== "raw" && t !== leader);
  // Older chats stay at the end: they are gone after the handover.
  const movable = agents.filter(t => !t.source);
  const { dragIdx, overIdx, onPointerDown } = useDragReorder({ items: movable, direction: "vertical", itemSelector: ".team-member[data-idx]", ghost: ".team-top", onReorder: next => onReorder(next.map(t => t.id)) });
  const dragOf = (idx: number): Drag | undefined => {
    if (idx < 0 || movable.length < 2) return;
    const moves = dragIdx !== null && overIdx !== dragIdx && overIdx !== dragIdx + 1;
    return { idx, dragged: dragIdx === idx, line: !moves ? undefined : overIdx === idx ? "before" : overIdx === idx + 1 && idx === movable.length - 1 ? "after" : undefined, onDown: e => onPointerDown(e, idx) };
  };
  const answers = work.reports.filter(r => r.kind === "answer").length;
  return (
    <aside className="team-panel" aria-label={`Team ${team.name}`}>
      <div className="team-head">
        <span className="team-mark" style={{ background: team.color }} />
        <strong className="truncate">{team.name}</strong>
        <button className="btn" onClick={onAdd}>Add</button>
        <button className="tab-action-btn" aria-label="Hide the team panel" title="Hide" onClick={onHide}><X size={13} /></button>
      </div>
      {leader && <FlowOverview messages={teamWork.messages[team.id] ?? NO_MESSAGES} leader={leader} members={agents} projectIcons={projectIcons} shown={flowShown} onToggle={onFlow} />}
      {leader && (
        <>
          <Member key={leader.id} role="Orchestrator" heard={teamWork.heard} tab={leader} status={tabStatus[leader.id]} reports={reporting.has(leader.id)} projectIcons={projectIcons} active={leader.id === activeTabId} onOpen={() => onOpen(leader.id)} onRenew={() => onRenew(leader.id)}>
            {answers > 0 && teamWork.holds[team.id] && (
              <div className="team-held-why">{answers === 1 ? "1 answer waits" : `${answers} answers wait`}: {teamWork.holds[team.id].why}
                {teamWork.holds[team.id].now && <button className="btn" onClick={() => teamWork.report(team.id)}>Give now</button>}
              </div>
            )}
          </Member>
          <div className="team-orders">
            <label>Its prompts <select aria-label="How prompts are sent" value={work.ask ? "ask" : "go"} onChange={e => teamWork.set(team.id, { ask: e.target.value === "ask" })}>
              <option value="go">Send straight away</option>
              <option value="ask">Ask me first</option>
            </select></label>
            <button className={`btn ${work.paused ? "btn-primary" : ""}`} title="Holds new prompts and answers. Agents that work go on." onClick={() => teamWork.set(team.id, { paused: !work.paused })}>{work.paused ? "Continue" : "Pause"}</button>
          </div>
        </>
      )}
      {(handover || leader) && (
        <div className="team-handover">
          {handover ? <>
            <strong>Handover</strong>
            <p>It asks the agents, then writes the notes. Read and correct them, then let it take over. Until then the agents are only asked.</p>
            {handover.changed?.length ? <p className="team-problem" role="alert">Changed files since it began: {handover.changed.map(p => projectIcons[p.toLowerCase()]?.customName || folderName(p)).join(", ")}. If that was not you, look at it before you go on.</p> : null}
            {!answers && held && <p>Its next message waits: {held.why}</p>}
          </> : null}
          <div className="team-acts">
            {!handover && <button className="btn" title="Let it learn what exists from you and your chats" onClick={onHandover}>Hand over</button>}
            {notes && <button className="btn" onClick={async () => setNoNotes(!await onNotes())}>Open notes</button>}
            {handover && <button className="btn btn-primary" onClick={() => onEndHandover(true)}>Take over</button>}
            {handover && <button className="btn" onClick={() => onEndHandover(false)}>Stop handover</button>}
          </div>
          {noNotes && <p role="status">The orchestrator has not written them yet.</p>}
        </div>
      )}
      {agents.map(tab => (
        <Member key={tab.id} drag={dragOf(movable.indexOf(tab))} only={!!tab.source} role={tab.source && "Only asked"} heard={teamWork.heard} tab={tab} status={tabStatus[tab.id]} reports={reporting.has(tab.id)} projectIcons={projectIcons} active={tab.id === activeTabId} onOpen={() => onOpen(tab.id)} onRenew={() => onRenew(tab.id)}>
          {work.out.filter(o => o.to === tab.id && teamWork.holds[o.id]).map(o => <Held key={o.id} item={o} held={teamWork.holds[o.id]} approve={!!work.ask && !o.ok} onSend={() => teamWork.release(team.id, o.id)} onDrop={() => teamWork.drop(team.id, o.id)} />)}
        </Member>
      ))}
    </aside>
  );
}
