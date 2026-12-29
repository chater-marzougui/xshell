import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { tabName } from "../../lib/tabNames";
import type { SessionInfo, Tab } from "../../types";
import { timeAgo } from "../../utils";
import "../../styles/team.css";

// A chat that is only asked: one of an open tab, or from history.
export interface Source { tab?: Tab; session?: SessionInfo; last?: string }

interface Props {
  members: { tab: Tab; name: string }[]; // the chats that work, by the name of their project
  leader: Tab;
  tabs: Tab[];
  onDone: (words: string, sources: Source[]) => void;
  onCancel: () => void;
}
interface Chat extends Source { id: string; title: string }

const SHOWN = 6;
const readable = (agent?: string) => agent !== "cursor" && agent !== "antigravity"; // their answers can't be read
const size = (s?: SessionInfo) => s && [timeAgo(s.timestamp), s.message_count > 0 && `${s.message_count} ${s.message_count === 1 ? "prompt" : "prompts"}`, s.context_tokens > 0 && `${Math.round(s.context_tokens / 1000)}k tokens`].filter(Boolean).join(", ");

// What the user tells the orchestrator before it takes over, and which chats it may ask.
export function HandoverDialog({ members, leader, tabs, onDone, onCancel }: Props) {
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [all, setAll] = useState<Set<string>>(() => new Set()); // projects whose older chats are all shown
  const [sessions, setSessions] = useState<Record<string, SessionInfo[]>>({});
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel.current(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  const paths = [...new Set(members.map(m => m.tab.projectPath ?? ""))].join("\n");
  useEffect(() => {
    for (const path of paths.split("\n").filter(Boolean)) {
      invoke<SessionInfo[]>("get_sessions", { encodedName: path.replace(/[^a-zA-Z0-9]/g, "-") }).then(found => setSessions(prev => ({ ...prev, [path]: found }))).catch(() => {});
    }
  }, [paths]);

  const taken = new Set([leader, ...members.map(m => m.tab)].map(t => t.id));
  const chatsOf = (path: string): Chat[] => {
    const past = [...(sessions[path] ?? [])].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const same = tabs.filter(t => t.shellMode !== "raw" && t.type === "terminal" && t.projectPath?.toLowerCase() === path.toLowerCase());
    const inTabs = new Set(same.map(t => t.sessionId));
    const open = same.filter(t => !taken.has(t.id) && readable(t.agent)).map(tab => {
      const session = past.find(s => s.id === tab.sessionId);
      return { id: tab.id, title: tabName(tab), tab, session, last: session?.timestamp };
    });
    return [...open, ...past.filter(s => !inTabs.has(s.id) && readable(s.agent)).map(session => ({ id: session.id, title: session.title, session, last: session.timestamp }))];
  };
  const projects = members.filter((m, i) => members.findIndex(o => o.tab.projectPath === m.tab.projectPath) === i).map(m => ({ ...m, path: m.tab.projectPath ?? "", chats: chatsOf(m.tab.projectPath ?? "") }));
  const toggle = (id: string) => setPicked(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const done = () => onDone(words, projects.flatMap(p => p.chats).filter(c => picked.has(c.id)).map(({ tab, session, last }) => ({ tab, session, last })));

  return (
    <div className="settings-overlay" onPointerDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="settings-panel team-dialog" role="dialog" aria-label="Hand over to the orchestrator" onSubmit={e => { e.preventDefault(); done(); }}>
        <div className="settings-header">Hand over to the orchestrator</div>
        <div className="settings-body">
          <label className="team-words">What exists, in your words
            <textarea autoFocus rows={4} value={words} onChange={e => setWords(e.target.value)} placeholder="What you are working on, what is stuck, what it can ignore, how you like things done" />
          </label>
          <p className="team-hint">It asks the chats of the team, writes what it learned to a notes file, and hands out no work before you confirm it. Tick older chats it may ask too. They are only asked, and a long one costs more, because it is read again.</p>
          {projects.map(({ path, name, tab, chats }) => {
            const shown = all.has(path) ? chats : chats.filter((c, i) => i < SHOWN || picked.has(c.id));
            return (
              <fieldset key={path} className="team-sources">
                <legend>{name}</legend>
                <div className="team-source on">In the team: {tabName(tab)}</div>
                {shown.map(c => (
                  <label key={c.id} className="team-source" title={c.title}>
                    <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="truncate">{c.title}</span>
                    <small>{[c.tab && "open", size(c.session)].filter(Boolean).join(", ")}</small>
                  </label>
                ))}
                {shown.length < chats.length && <button type="button" className="btn" onClick={() => setAll(prev => new Set(prev).add(path))}>Show {chats.length - shown.length} more</button>}
              </fieldset>
            );
          })}
        </div>
        <div className="team-foot">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary">Start handover</button>
        </div>
      </form>
    </div>
  );
}
