import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { deleteFile, importAnimation } from "../lib/animations";
import { getAppearance, setAppearance, useAppearance } from "../lib/appearance";
import { applyLook, describeLook, earliest, undoLook, type LookState, type Terminal, type Undo } from "../lib/look";

const LOOK_MS = 1000, SETTLE_MS = 300, SHOWN = 4;

interface Options {
  ready: boolean; // the settings are loaded
  projects: LookState["projects"];
  icons: LookState["icons"];
  terminal: Terminal;
  setIcons: (icons: LookState["icons"]) => void;
  setTerminal: (terminal: Terminal) => void;
}

// Applies what agents ask for while the user allows it, and tells the user, who can undo it.
export function useAgentLook(options: Options): { notice: ReactNode } {
  const appearance = useAppearance();
  const on = options.ready && appearance.agentsCanChange;
  const latest = useRef(options);
  latest.current = options;
  const [told, setTold] = useState<{ done: string[]; undo: Undo } | null>(null);
  const now = (): LookState => ({ ...latest.current, appearance: getAppearance() });
  const show = (next: LookState) => {
    const was = latest.current;
    if (next.icons !== was.icons) was.setIcons(next.icons);
    if (JSON.stringify(next.terminal) !== JSON.stringify(was.terminal)) was.setTerminal(next.terminal);
    // For what runs before the next render.
    latest.current = { ...was, icons: next.icons, terminal: next.terminal };
    setAppearance(next.appearance);
  };

  const { projects, icons, terminal } = options;
  const look = on ? JSON.stringify(describeLook({ projects, icons, terminal, appearance }), null, 2) : "";
  useEffect(() => {
    if (!look) return;
    const timer = setTimeout(() => { invoke("publish_look", { content: look })?.catch(() => {}); }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [look]);

  // The instructions may be from an older version of xshell.
  useEffect(() => { if (on) invoke("set_look_skill", { on: true })?.catch(() => {}); }, [on]);

  useEffect(() => {
    if (!on) return;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const text = await invoke<string | null>("take_look_change");
        if (!text) return;
        let change: unknown;
        let answer: { done: string[]; problems: string[] };
        try { change = JSON.parse(text); } catch (e) { change = undefined; answer = { done: [], problems: [`change.json is not valid JSON: ${(e as Error).message}`] }; }
        if (change !== undefined) {
          const result = await applyLook(change, now, { picture: path => invoke<string>("keep_picture", { path }), animation: importAnimation });
          answer = result;
          if (result.done.length) {
            show(result.next);
            setTold(before => before ? { done: [...before.done, ...result.done], undo: earliest(before.undo, result.undo) } : result);
          }
        }
        const { done, problems } = answer!;
        await invoke("answer_look", { content: JSON.stringify({ ok: problems.length === 0, done, problems }, null, 2) });
      } catch { /* the next one may do */ } finally { busy = false; }
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [on]);

  if (!told) return { notice: null };
  const undo = () => {
    const added = getAppearance().customAnimations.filter(a => told.undo.added.includes(a.id));
    show(undoLook(now(), told.undo));
    added.forEach(a => deleteFile(a.file));
    setTold(null);
  };
  return {
    notice: (
      <div className="notice-card" role="status">
        <div className="leftover-title">An agent changed the look</div>
        <ul className="notice-commits">
          {told.done.slice(0, SHOWN).map((line, i) => <li key={i} className="truncate" title={line}>{line}</li>)}
          {told.done.length > SHOWN && <li>and {told.done.length - SHOWN} more</li>}
        </ul>
        <div className="notice-actions">
          <button className="btn" onClick={undo}>Undo</button>
          <button className="btn btn-primary" onClick={() => setTold(null)}>Keep</button>
        </div>
      </div>
    ),
  };
}
