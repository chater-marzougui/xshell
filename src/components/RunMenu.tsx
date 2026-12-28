import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Pencil, Pin, Play, X } from "lucide-react";
import { commandFrom, suggestions, type Suggested } from "../lib/runCommands";
import type { ProjectCommand } from "../types";

interface Props {
  project: { name: string; path: string };
  commands: ProjectCommand[];
  onRun: (name: string, command: string) => void;
  onSave: (commands: ProjectCommand[]) => void;
  showTooltip: (text: string, el: HTMLElement) => void;
  hideTooltip: () => void;
}

const WIDTH = 300; // matches .run-menu

// The tab bar's Run button and its menu of the project's commands.
export function RunMenu({ project, commands, onRun, onSave, showTooltip, hideTooltip }: Props) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [scripts, setScripts] = useState<Suggested[]>([]);
  const [form, setForm] = useState<ProjectCommand | null>(null); // an empty id: a new command
  const ref = useRef<HTMLDivElement>(null);
  const open = !!at;
  const label = `Run a command in ${project.name}`;
  const close = () => { setAt(null); setForm(null); };

  useEffect(() => {
    if (!open) return;
    let stale = false;
    invoke<Suggested[]>("list_project_scripts", { projectPath: project.path }).then(found => { if (!stale) setScripts(found); }).catch(() => {});
    const click = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", click, true);
    document.addEventListener("keydown", key);
    return () => { stale = true; document.removeEventListener("pointerdown", click, true); document.removeEventListener("keydown", key); };
  }, [open, project.path]);

  const run = (name: string, command: string) => { close(); onRun(name, command); };
  const saved = form && commandFrom(form.name, form.command, form.id || crypto.randomUUID());
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!saved) return;
    onSave(form!.id ? commands.map(c => c.id === saved.id ? saved : c) : [...commands, saved]);
    setForm(null);
  };
  const row = (name: string, command: string) => (
    <button className="run-item" title={command} onClick={() => run(name, command)}>
      <span className="run-name">{name}</span>
      <span className="run-command">{command}</span>
    </button>
  );
  const scriptRows = suggestions(scripts, commands);

  return (
    <div className="run-anchor" ref={ref}>
      <button className={`tab-action-btn ${open ? "active" : ""}`} aria-label={label} aria-expanded={open}
        onClick={(e) => { hideTooltip(); const rect = e.currentTarget.getBoundingClientRect(); if (open) close(); else setAt({ top: rect.bottom + 4, left: Math.max(4, Math.min(rect.left, window.innerWidth - WIDTH - 4)) }); }}
        onMouseEnter={(e) => showTooltip(label, e.currentTarget)} onMouseLeave={hideTooltip}>
        <Play size={12} />
      </button>
      {at && (
        <div className="tab-dropdown run-menu" role="dialog" aria-label={label} style={at}>
          {commands.map(c => (
            <div key={c.id} className="run-row">
              {row(c.name, c.command)}
              <button className="run-icon" aria-label={`Edit ${c.name}`} title="Edit" onClick={() => setForm(c)}><Pencil size={12} /></button>
              <button className="run-icon" aria-label={`Remove ${c.name}`} title="Remove" onClick={() => { onSave(commands.filter(o => o.id !== c.id)); if (form?.id === c.id) setForm(null); }}><X size={12} /></button>
            </div>
          ))}
          {scriptRows.length > 0 && <div className="tab-dropdown-header">From package.json</div>}
          {scriptRows.map(s => (
            <div key={s.name} className="run-row">
              {row(s.name, s.command)}
              <button className="run-icon" aria-label={`Save ${s.name}`} title="Save to the list" onClick={() => onSave([...commands, { id: crypto.randomUUID(), ...s }])}><Pin size={12} /></button>
            </div>
          ))}
          {(commands.length > 0 || scriptRows.length > 0) && <div className="tab-dropdown-divider" />}
          {form ? (
            <form className="run-form" key={form.id} onSubmit={save}>
              <input aria-label="Name" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input autoFocus aria-label="Command" placeholder="Command" spellCheck={false} value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
              <button type="submit" className="btn btn-primary" disabled={!saved}>Save</button>
            </form>
          ) : <button className="run-item" onClick={() => setForm({ id: "", name: "", command: "" })}><span className="run-name">Add a command…</span></button>}
        </div>
      )}
    </div>
  );
}
