import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AgentId } from "../../agents";
import { canLead, cantJoin, choices, firstChoice, type Choices } from "../../lib/team";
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
  team?: { name: string; paths: string[]; led: boolean }; // to add to; otherwise a new one
  onDone: (name: string, picked: Picked[], leader?: Picked) => void;
  onCancel: () => void;
}

// Chooses the projects of a team and the chat each of them goes on with.
export function TeamDialog({ projects, projectIcons, tabs, agents, defaultAgent, team, onDone, onCancel }: Props) {
  const [name, setName] = useState(team?.name ?? "My team");
  const [picked, setPicked] = useState<Record<string, string>>({}); // by path; "" = the first choice
  const [sessions, setSessions] = useState<Record<string, SessionInfo[]>>({});
  const [lead, setLead] = useState({ path: "", choice: "" }); // the orchestrator's project and chat
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel.current(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  const listOf = (path: string): Choices => choices(path, tabs, sessions[path] ?? [], agents);
  const choiceOf = (path: string) => picked[path] || firstChoice(listOf(path), defaultAgent);
  const read = (path: string) => {
    if (!sessions[path]) invoke<SessionInfo[]>("get_sessions", { encodedName: path.replace(/[^a-zA-Z0-9]/g, "-") }).then(found => setSessions(prev => ({ ...prev, [path]: found }))).catch(() => {});
  };
  const toggle = (path: string) => { setPicked(({ [path]: was, ...rest }) => was === undefined ? { ...rest, [path]: "" } : rest); read(path); };
  const leads = agents.filter(canLead), offered = leads.length > 0 && !team?.led;
  const leadList = choices(lead.path, tabs.filter(t => canLead(t.agent)), (sessions[lead.path] ?? []).filter(s => canLead(s.agent as AgentId | undefined)), leads);
  const leadChoice = lead.choice || (leadList.fresh.find(f => f.value === `new:${defaultAgent}`) ?? leadList.fresh[0])?.value || "";
  const shownName = (p: ProjectInfo) => projectIcons[p.path.toLowerCase()]?.customName || p.name;
  const pick = (project: ProjectInfo, choice: string): Picked => ({ project, choice, session: sessions[project.path]?.find(s => choice === `past:${s.id}`) });
  const chosen = projects.filter(p => picked[p.path] !== undefined);
  const done = () => {
    const leader = projects.find(p => p.path === lead.path), led = leader && pick(leader, leadChoice);
    // A chat can't have both jobs.
    const members = chosen.map(p => pick(p, choiceOf(p.path))).filter(m => m.choice.startsWith("new:") || m.choice !== led?.choice);
    onDone(name.trim() || "My team", members, led);
  };
  const enough = chosen.length > 0 || (!!team && !!lead.path);

  return (
    <div className="settings-overlay" onPointerDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="settings-panel team-dialog" role="dialog" aria-label={team ? `Add projects to ${team.name}` : "New team"} onSubmit={e => { e.preventDefault(); if (enough) done(); }}>
        <div className="settings-header">{team ? `Add projects to ${team.name}` : "New team"}</div>
        <div className="settings-body">
          {!team && <label className="team-name">Name <input type="text" autoFocus value={name} maxLength={40} onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} /></label>}
          {offered && (
            <div className="team-lead">
              <label>Orchestrator <select aria-label="Orchestrator's project" value={lead.path} onChange={e => { const path = e.target.value; setLead({ path, choice: "" }); if (path) read(path); }}>
                <option value="">None: you hand out the work</option>
                {projects.filter(p => !cantJoin(p.path)).map(p => <option key={p.path} value={p.path}>In {shownName(p)}</option>)}
              </select></label>
              {lead.path && <select aria-label="Orchestrator's chat" value={leadChoice} onChange={e => { const choice = e.target.value; setLead(l => ({ ...l, choice })); }}>
                {[...leadList.fresh, ...leadList.open, ...leadList.past].map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>}
              <p className="team-hint">An agent that hands out work to the others and gets their answers. You talk to it, and still to all the others.</p>
            </div>
          )}
          <p className="team-hint">Choose the projects, and the chat each one goes on with. Chats keep everything that was said.</p>
          {projects.map(p => {
            const settings = projectIcons[p.path.toLowerCase()];
            const shown = shownName(p);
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
          <button type="submit" className="btn btn-primary" disabled={!enough}>{team ? "Add" : "Create team"}</button>
        </div>
      </form>
    </div>
  );
}
