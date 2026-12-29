import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import type { Bundle } from "../../lib/bundles";
import { hasUnsent, interrupt, sendPrompt } from "../../lib/prompting";
import { excerpt, type TabStatus } from "../../lib/tabStatus";
import { memberState, STATE_LABEL } from "../../lib/team";
import type { ProjectSettings, Tab } from "../../types";
import { StatusDot, tabLook } from "../TabBar";
import "../../styles/team.css";

interface Props {
  team: Bundle;
  members: Tab[];
  tabStatus: Record<string, TabStatus>;
  reporting: Set<string>; // tabs whose agent has told its state
  projectIcons: Record<string, ProjectSettings>;
  activeTabId: string;
  onOpen: (tabId: string) => void;
  onRenew: (tabId: string) => void;
  onAdd: () => void;
  onHide: () => void;
}

const UNSENT = "You have unsent text in its tab.";

function Member({ tab, status, reports, projectIcons, active, onOpen, onRenew }: { tab: Tab; status?: TabStatus; reports: boolean; projectIcons: Record<string, ProjectSettings>; active: boolean; onOpen: () => void; onRenew: () => void }) {
  const state = memberState(tab, status, reports);
  const { title, subtitle, icon } = tabLook(tab, projectIcons);
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; retry?: boolean } | null>(null);

  // What it last said, or asks. While it works there is nothing new to read.
  const agent = tab.agent || "claude", sessionId = tab.sessionId ?? "", projectPath = tab.projectPath ?? "";
  const working = status === "working", waiting = status === "waiting";
  useEffect(() => {
    if (working) return;
    let current = true;
    invoke<string | null>("last_words", { agent, sessionId, projectPath, waiting }).then(words => { if (current) setSaid(words); }).catch(() => {});
    return () => { current = false; };
  }, [agent, sessionId, projectPath, working, waiting]);

  const send = async (anyway = false) => {
    if (!text.trim()) return;
    setProblem(null);
    const result = await sendPrompt(tab.id, text, anyway).catch(() => "closed" as const);
    if (result === "sent") { setSent(text.trim()); setText(""); }
    else if (result === "unsent") setProblem({ text: UNSENT, retry: true });
    else if (result === "closed") setProblem({ text: "This agent is not running. Open its tab to start it." });
  };
  const renew = () => { if (hasUnsent(tab.id)) setProblem({ text: UNSENT }); else onRenew(); };
  const last = working && sent ? `You: ${sent}` : excerpt(said ?? "");

  return (
    <section className={`team-member ${state === "waiting" ? "hot" : ""} ${active ? "active" : ""}`} aria-label={title}>
      <div className="team-row">
        {icon}
        <button className="team-title truncate" title={`Open ${title}`} onClick={onOpen}>{title}</button>
        <StatusDot status={status} />
        <span className={`team-state ${state}`}>{STATE_LABEL[state]}</span>
      </div>
      {subtitle && <div className="team-project">{subtitle}</div>}
      <div className="team-last">{last || (state === "starting" ? "Open its tab: it may still be starting, or ask something first." : "Nothing said yet.")}</div>
      <div className="team-acts">
        <button className={`btn ${state === "waiting" ? "btn-primary" : ""}`} onClick={onOpen}>{state === "waiting" ? "Answer" : "Open tab"}</button>
        {working && (agent === "claude" || agent === "codex") && <button className="btn" onClick={() => interrupt(tab.id)}>Stop</button>}
        {!working && !waiting && state !== "starting" && <button className="btn" onClick={renew}>New conversation</button>}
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

// Beside the terminals of a team: its agents, what they do, and a place to write to each.
export function TeamPanel({ team, members, tabStatus, reporting, projectIcons, activeTabId, onOpen, onRenew, onAdd, onHide }: Props) {
  return (
    <aside className="team-panel" aria-label={`Team ${team.name}`}>
      <div className="team-head">
        <span className="team-mark" style={{ background: team.color }} />
        <strong className="truncate">{team.name}</strong>
        <button className="btn" onClick={onAdd}>Add project</button>
        <button className="tab-action-btn" aria-label="Hide the team panel" title="Hide. Right-click the team's name in the tab bar to show it again." onClick={onHide}><X size={13} /></button>
      </div>
      {members.filter(t => t.shellMode !== "raw").map(tab => (
        <Member key={tab.id} tab={tab} status={tabStatus[tab.id]} reports={reporting.has(tab.id)} projectIcons={projectIcons} active={tab.id === activeTabId} onOpen={() => onOpen(tab.id)} onRenew={() => onRenew(tab.id)} />
      ))}
    </aside>
  );
}
