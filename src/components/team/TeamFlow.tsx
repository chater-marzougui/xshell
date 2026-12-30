import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { User, X } from "lucide-react";
import { lanes as lanesOf, type Lane, type Message } from "../../lib/teamLog";
import { plain, type TabStatus } from "../../lib/tabStatus";
import { memberState, STATE_LABEL } from "../../lib/team";
import type { ProjectSettings, Tab } from "../../types";
import { StatusDot, tabLook } from "../TabBar";
import "../../styles/team.css";

interface Team { messages: Message[]; leader: Tab; members: Tab[]; projectIcons: Record<string, ProjectSettings> }

const OVERVIEW = 9; // messages in the small picture
const JUST_NOW_MS = 2000;

const nameOf = (tab: Tab, icons: Record<string, ProjectSettings>) => { const { title, subtitle } = tabLook(tab, icons); return subtitle || title; };
const kind = ({ from, to }: Message) => from === "you" || to === "you" ? "user" : from === "lead" ? "order" : "answer";
const icon = (lane: Lane, { leader, members, projectIcons }: Team) => {
  const tab = lane.id === "lead" ? leader : members.find(m => m.id === lane.id);
  return lane.id === "you" ? <User size={14} aria-hidden="true" /> : tab ? tabLook(tab, projectIcons).icon : <span className="tab-dot" />;
};
const lanesFor = (team: Team, messages: Message[]) => lanesOf(messages, team.members.map(m => ({ id: m.id, name: nameOf(m, team.projectIcons) })));

// An arrow from lane to lane, with its text over it. Lanes are equally wide.
function Arrow({ message, lanes, children }: { message: Message; lanes: Lane[]; children?: React.ReactNode }) {
  const [from, to] = [message.from, message.to].map(p => lanes.findIndex(l => l.id === p));
  const wide = 100 / lanes.length;
  return (
    <div className={`flow-arrow ${kind(message)} ${to > from ? "right" : "left"} ${Date.now() - message.at < JUST_NOW_MS ? "new" : ""}`} style={{ marginLeft: `${(Math.min(from, to) + 0.5) * wide}%`, width: `${Math.abs(from - to) * wide}%` }}>{children}</div>
  );
}
const Lines = ({ lanes }: { lanes: Lane[] }) => <>{lanes.map((l, i) => <span key={l.id} className="flow-line" style={{ left: `${(i + 0.5) * 100 / lanes.length}%` }} />)}</>;

// The small picture in the panel. A click shows all messages.
export function FlowOverview({ shown, onToggle, ...team }: Team & { shown: boolean; onToggle: () => void }) {
  const last = team.messages.slice(-OVERVIEW), lanes = lanesFor(team, last), count = team.messages.length;
  return (
    <button className="flow-small" aria-pressed={shown} onClick={onToggle}>
      <span className="flow-icons">{lanes.map(l => <span key={l.id} title={l.name}>{icon(l, team)}</span>)}</span>
      <span className="flow-body" aria-hidden="true"><Lines lanes={lanes} />{last.map(m => <Arrow key={m.id} message={m} lanes={lanes} />)}</span>
      <span className="flow-count">{!count ? "Messages will show here" : `${count === 1 ? "1 message" : `${count} messages`}. ${shown ? "Click to go back" : "Click to read"}`}</span>
    </button>
  );
}

function Text({ message, lanes }: { message: Message; lanes: Lane[] }) {
  const [whole, setWhole] = useState(false);
  const name = (p: string) => lanes.find(l => l.id === p)?.name ?? "";
  const time = new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <button className={`flow-text ${whole ? "whole" : ""}`} aria-expanded={whole} title={`${name(message.from)} to ${name(message.to)}, ${time}`} onClick={() => setWhole(w => !w)}>
      <span>{(whole ? message.text : plain(message.text)) || "Typed in its tab; shown here when the agent is done"}</span>
    </button>
  );
}

// All messages of a team, in place of the terminal.
export function TeamFlow({ name, tabStatus, reporting, onOpen, onClose, ...team }: Team & { name: string; tabStatus: Record<string, TabStatus>; reporting: Set<string>; onOpen: (tabId: string) => void; onClose: () => void }) {
  const { messages, leader, members } = team, lanes = lanesFor(team, messages);
  const box = useRef<HTMLDivElement>(null), atEnd = useRef(true);
  useEffect(() => { box.current?.focus(); }, []);
  useLayoutEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages]);
  return (
    <section className="team-flow" aria-label={`Messages of ${name}`} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header><strong className="truncate">Messages of {name}</strong><button className="tab-action-btn" aria-label="Close the messages" onClick={onClose}><X size={14} /></button></header>
      <div className="flow-scroll" ref={box} tabIndex={-1} onScroll={e => { const { scrollTop, scrollHeight, clientHeight } = e.currentTarget; atEnd.current = scrollHeight - scrollTop - clientHeight < 40; }}>
        <div className="flow-lanes" style={{ minWidth: lanes.length * 150 }}>
          <div className="flow-heads">{lanes.map(l => {
            const tab = l.id === "lead" ? leader : members.find(m => m.id === l.id);
            if (!tab) return <span key={l.id} className={`flow-head ${l.gone ? "gone" : ""}`} title={l.gone ? "Not in the team any more" : undefined}>{icon(l, team)}<span className="truncate">{l.name}</span></span>;
            const status = tabStatus[tab.id];
            return <button key={l.id} className="flow-head" title={`Open its tab. ${STATE_LABEL[memberState(tab, status, reporting.has(tab.id))]}`} onClick={() => onOpen(tab.id)}>{icon(l, team)}<span className="truncate">{l.name}</span><StatusDot status={status} of={tab.id} /></button>;
          })}</div>
          <div className="flow-body"><Lines lanes={lanes} />
            {messages.map(m => <Arrow key={m.id} message={m} lanes={lanes}><Text message={m} lanes={lanes} /></Arrow>)}
          </div>
          {!messages.length && <p className="team-hint">No messages yet. Give the orchestrator a task to start.</p>}
        </div>
      </div>
    </section>
  );
}
