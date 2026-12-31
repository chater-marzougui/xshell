import { useState } from "react";
import { MAX_MINUTES, MIN_MINUTES, sleepSettings, type SleepSettings as Settings } from "../lib/idleSleep";

const TIMES: [number, string][] = [[15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"], [480, "8 hours"]];
const KEEP = [0, 1, 2, 3, 5];

// The time and how many stay awake. The switches beside them are the usual ones of the settings.
export function SleepTime({ value, onChange }: { value: Settings; onChange: (next: Settings) => void }) {
  const known = TIMES.some(([m]) => m === value.minutes);
  const [own, setOwn] = useState(!known);
  const [draft, setDraft] = useState(String(value.minutes));
  const save = () => { const next = sleepSettings({ ...value, minutes: draft.trim() ? Number(draft) : NaN }); setDraft(String(next.minutes)); onChange(next); };
  return (
    <span className="sleep-time">
      <select className="settings-select" aria-label="Sleep after" value={own ? "own" : value.minutes} disabled={!value.on}
        onChange={e => { if (e.target.value === "own") { setOwn(true); setDraft(String(value.minutes)); } else { setOwn(false); onChange({ ...value, minutes: Number(e.target.value) }); } }}>
        {TIMES.map(([minutes, label]) => <option key={minutes} value={minutes}>{label}</option>)}
        <option value="own">Other…</option>
      </select>
      {own && <><input className="settings-select sleep-minutes" type="number" aria-label="Minutes" min={MIN_MINUTES} max={MAX_MINUTES} value={draft} disabled={!value.on}
        onChange={e => setDraft(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === "Enter") save(); }} /> minutes</>}
    </span>
  );
}

export function SleepKeep({ value, onChange }: { value: Settings; onChange: (next: Settings) => void }) {
  const counts = KEEP.includes(value.keep) ? KEEP : [...KEEP, value.keep];
  return (
    <select className="settings-select" aria-label="Always keep awake" value={value.keep} disabled={!value.on} onChange={e => onChange({ ...value, keep: Number(e.target.value) })}>
      {counts.map(n => <option key={n} value={n}>{n === 0 ? "None" : n === 1 ? "The last one I used" : `The last ${n} I used`}</option>)}
    </select>
  );
}
