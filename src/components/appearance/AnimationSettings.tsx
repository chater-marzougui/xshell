import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { getAppearance, setAppearance, useAppearance } from "../../lib/appearance";
import { deleteFile, guessFrames, importAnimation, pictureFrom, speedOf, useAnimations, type Animation, type CustomAnimation, type Loaded } from "../../lib/animations";
import { Section, SettingRow } from "../SettingsView";
import { ConfirmDialog } from "../ConfirmDialog";
import { AnimationPicture } from "../WorkingSprite";
import "../../styles/animations.css";

interface Chosen { id: string; name: string; file: string; info: Loaded }

const addOwn = (own: CustomAnimation) => setAppearance({ customAnimations: [...getAppearance().customAnimations, own] });

// The number of pictures and the name of a PNG that was just chosen.
function NewStrip({ chosen: { info, ...own }, speed, onAdd, onCancel }: { chosen: Chosen; speed: number; onAdd: (own: CustomAnimation) => void; onCancel: () => void }) {
  const [count, setCount] = useState(() => String(guessFrames(info.w, info.h)));
  const [name, setName] = useState(own.name);
  const frames = Math.min(24, Math.max(1, Math.round(Number(count)) || 1));
  return (
    <form className="anim-new" aria-label="New animation" noValidate
      onSubmit={e => { e.preventDefault(); onAdd({ ...own, name: name.trim() || own.name, frames }); }}
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); } }}>
      <span className="anim-play"><AnimationPicture picture={pictureFrom(info, frames)} speed={speed} /></span>
      <label>Pictures <input type="number" aria-label="Number of pictures" min={1} max={24} value={count} onChange={e => setCount(e.target.value)} autoFocus /></label>
      <label>Name <input type="text" aria-label="Name" maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
      <button type="submit" className="btn btn-primary">Add</button>
      <button type="button" className="btn" onClick={onCancel}>Cancel</button>
    </form>
  );
}

function Tile({ animation: { id, name, own, picture }, on, speed, onDelete }: { animation: Animation; on: boolean; speed: number; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const rename = useRef<HTMLButtonElement>(null);
  // After Enter or Escape the keyboard goes back to where it was.
  const back = useRef(false);
  useEffect(() => { if (draft === null && back.current) { back.current = false; rename.current?.focus(); } }, [draft]);
  const close = (save: boolean) => {
    const to = draft?.trim();
    if (save && to) setAppearance({ customAnimations: getAppearance().customAnimations.map(a => (a.id === id ? { ...a, name: to } : a)) });
    setDraft(null);
  };
  const toggle = (checked: boolean) => {
    const others = getAppearance().animationsOff.filter(x => x !== id);
    setAppearance({ animationsOff: checked ? others : [...others, id] });
  };
  return (
    <div className={`anim-tile${on ? "" : " anim-off"}`}>
      <label className="anim-pick">
        <span className="anim-play">{picture ? <AnimationPicture picture={picture} speed={speed} /> : <span className="anim-note">{picture === null ? "Can't read" : "Loading…"}</span>}</span>
        <span className="anim-check">
          <input type="checkbox" aria-label={name} checked={on} onChange={e => toggle(e.target.checked)} />
          {draft === null && <span className="anim-name" title={name}>{name}</span>}
        </span>
      </label>
      {draft !== null && (
        <input type="text" className="anim-rename" aria-label={`New name for ${name}`} maxLength={40} value={draft} autoFocus
          onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={() => close(true)}
          onKeyDown={e => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault(); e.stopPropagation();
            back.current = true;
            close(e.key === "Enter");
          }} />
      )}
      {own && (
        <div className="anim-actions">
          <button ref={rename} className="btn btn-ghost" aria-label={`Rename ${name}`} title="Rename" onClick={() => setDraft(name)}><Pencil size={11} /></button>
          <button className="btn btn-ghost" aria-label={`Delete ${name}`} title="Delete" onClick={onDelete}><Trash2 size={11} /></button>
        </div>
      )}
    </div>
  );
}

export function AnimationSettings() {
  const { animationsOff, animationSpeed } = useAppearance();
  const animations = useAnimations();
  const speed = speedOf(animationSpeed);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<CustomAnimation | null>(null);
  // A PNG still waiting for its form: its file goes when it is not added.
  const waiting = useRef<string | null>(null);
  const shown = useRef(true);
  const drop = () => { if (waiting.current) deleteFile(waiting.current); waiting.current = null; };
  useEffect(() => { shown.current = true; return () => { shown.current = false; drop(); }; }, []);

  const choose = async () => {
    setProblem("");
    setBusy(true);
    try {
      const path = await open({ multiple: false, filters: [{ name: "Animations", extensions: ["gif", "png", "webp", "json"] }] });
      if (typeof path !== "string") return;
      const found = await importAnimation(path);
      if (!shown.current) return deleteFile(found.file);
      drop();
      setChosen(null);
      if (found.file.endsWith(".png")) {
        waiting.current = found.file;
        setChosen(found);
      } else {
        const { info, ...own } = found;
        addOwn({ ...own, frames: info.frames ?? 1 });
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = ({ id, file }: CustomAnimation) => {
    const { customAnimations, animationsOff } = getAppearance();
    setAppearance({ customAnimations: customAnimations.filter(a => a.id !== id), animationsOff: animationsOff.filter(x => x !== id) });
    deleteFile(file);
    setAsking(null);
  };

  return (
    <Section title="Working animations" description="What a tab plays while its agent works. One of those you keep on is picked each time.">
      <div className="anim-grid">
        {animations.map(a => <Tile key={a.id} animation={a} on={!animationsOff.includes(a.id)} speed={speed} onDelete={() => setAsking(a.own!)} />)}
      </div>
      <SettingRow title="Speed" description="GIF and animated WebP files keep their own.">
        <span className="anim-speed">
          Slower
          <input type="range" aria-label="Animation speed" aria-valuetext={`${speed}×`} min={0.5} max={2} step={0.1} value={speed} onChange={e => setAppearance({ animationSpeed: Number(e.target.value) })} />
          Faster
        </span>
      </SettingRow>
      <div className="anim-add">
        <button className="btn" onClick={choose} disabled={busy}><Plus size={11} />Add your own</button>
        {chosen && <NewStrip key={chosen.file} chosen={chosen} speed={speed}
          onAdd={own => { waiting.current = null; setChosen(null); addOwn(own); }}
          onCancel={() => { drop(); setChosen(null); }} />}
        {problem && <div className="anim-problem" role="alert">{problem}</div>}
        <div className="anim-hint">GIF, PNG, WebP, or a .json drawing. An agent can make one: ask it for the format in the README.</div>
      </div>
      {asking && <ConfirmDialog title={`Delete "${asking.name}"?`} confirm="Delete" danger onConfirm={() => remove(asking)} onCancel={() => setAsking(null)} />}
    </Section>
  );
}
