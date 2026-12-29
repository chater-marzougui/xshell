import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AgentId } from "../../agents";
import { cantJoin, choices, firstChoice, type Choices } from "../../lib/team";
import type { ProjectInfo, ProjectSettings, SessionInfo, Tab } from "../../types";
import { TabProjectIcon } from "../TabBar";
import "../../styles/team.css";

export interface Picked { project: ProjectInfo; choice: string; session?: SessionInfo }

interface Props {
  projects: ProjectInfo[];
  projectIcons: Record<string, ProjectSettings>;
  tabs: Tab[];
  agents: AgentId[];
  defaultAgent: AgentId | "ask";
  team?: { name: string; paths: string[] }; // to add to; otherwise a new one
  onDone: (name: string, picked: Picked[]) => void;
  onCancel: () => void;
}

// Chooses the projects of a team and the chat each of them goes on with.
export function TeamDialog({ projects, projectIcons, tabs, agents, defaultAgent, team, onDone, onCancel }: Props) {
  const [name, setName] = useState(team?.name ?? "My team");
  const [picked, setPicked] = useState<Record<string, string>>({}); // by path; "" = the first choice
  const [sessions, setSessions] = useState<Record<string, SessionInfo[]>>({});
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel.current(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  const listOf = (path: string): Choices => choices(path, tabs, sessions[path] ?? [], agents);
  const choiceOf = (path: string) => picked[path] || firstChoice(listOf(path), defaultAgent);
  const toggle = (path: string) => {
    setPicked(({ [path]: was, ...rest }) => was === undefined ? { ...rest, [path]: "" } : rest);
    if (!sessions[path]) invoke<SessionInfo[]>("get_sessions", { encodedName: path.replace(/[^a-zA-Z0-9]/g, "-") }).then(found => setSessions(prev => ({ ...prev, [path]: found }))).catch(() => {});
  };
  const chosen = projects.filter(p => picked[p.path] !== undefined);
  const done = () => onDone(name.trim() || "My team", chosen.map(project => {
    const choice = choiceOf(project.path);
    return { project, choice, session: sessions[project.path]?.find(s => choice === `past:${s.id}`) };
  }));

  return (
    <div className="settings-overlay" onPointerDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="settings-panel team-dialog" role="dialog" aria-label={team ? `Add projects to ${team.name}` : "New team"} onSubmit={e => { e.preventDefault(); if (chosen.length) done(); }}>
        <div className="settings-header">{team ? `Add projects to ${team.name}` : "New team"}</div>
        <div className="settings-body">
          {!team && <label className="team-name">Name <input type="text" autoFocus value={name} maxLength={40} onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} /></label>}
          <p className="team-hint">Choose the projects, and the chat each one goes on with. Chats keep everything that was said.</p>
          {projects.map(p => {
            const settings = projectIcons[p.path.toLowerCase()];
            const shown = settings?.customName || p.name;
            const no = team?.paths.some(path => path.toLowerCase() === p.path.toLowerCase()) ? "Already in the team" : cantJoin(p.path);
            const on = picked[p.path] !== undefined;
            const list = on && listOf(p.path);
            return (
              <div key={p.path} className={`team-choice ${no ? "off" : ""}`}>
                <label title={p.path}>
                  <input type="checkbox" checked={on} disabled={!!no} onChange={() => toggle(p.path)} />
                  <TabProjectIcon iconValue={settings?.icon} color={settings?.color} strength={settings?.colorStrength} name={shown} linked={false} />
                  <span className="truncate">{shown}</span>
                </label>
                {no && <span className="team-no">{no}</span>}
                {list && (
                  <select aria-label={`Chat for ${shown}`} value={choiceOf(p.path)} onChange={e => { const value = e.target.value; setPicked(prev => ({ ...prev, [p.path]: value })); }}>
                    {list.open.length > 0 && <optgroup label="Open now">{list.open.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</optgroup>}
                    <optgroup label="New">{list.fresh.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</optgroup>
                    {list.past.length > 0 && <optgroup label="From history">{list.past.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</optgroup>}
                  </select>
                )}
              </div>
            );
          })}
          {!projects.length && <p className="team-hint">Add projects to the sidebar first.</p>}
        </div>
        <div className="team-foot">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!chosen.length}>{team ? "Add" : "Create team"}</button>
        </div>
      </form>
    </div>
  );
}
