import { useEffect, useState } from "react";
import { chordOf, defaultOf, refusal, setRecording, SHORTCUTS, shortcutLabel, useShortcuts, type CustomShortcuts, type ShortcutId } from "../lib/shortcuts";

const GROUPS = ["Everywhere", "Files", "Terminal"] as const;

// The Shortcuts page of the settings.
export function ShortcutSettings({ onChange }: { onChange: (custom: CustomShortcuts) => void }) {
  const custom = useShortcuts();
  const [recording, setListening] = useState<ShortcutId | null>(null);
  const [why, setWhy] = useState<{ id: ShortcutId; text: string } | null>(null);
  // Keeps the app's own shortcuts quiet meanwhile.
  useEffect(() => {
    setRecording(recording !== null);
    return () => setRecording(false);
  }, [recording]);

  const stop = () => { setListening(null); setWhy(null); };
  const save = (id: ShortcutId, keys: string | null | undefined) => {
    const { [id]: _, ...rest } = custom;
    onChange(keys === undefined || keys === defaultOf(id) ? rest : { ...rest, [id]: keys });
    stop();
  };
  const reset = (id: ShortcutId) => {
    // Another action may have taken the default since.
    const text = refusal(id, defaultOf(id));
    if (text) setWhy({ id, text }); else save(id, undefined);
  };
  const record = (id: ShortcutId, e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.key === "Escape") { stop(); return; }
    const chord = chordOf(e.nativeEvent);
    if (!chord) return;
    const text = refusal(id, chord);
    if (text) setWhy({ id, text }); else save(id, chord);
  };

  return (
    <>
      {GROUPS.map(group => (
        <div className="settings-section" key={group}>
          <div className="settings-section-head"><div className="settings-section-title">{group}</div></div>
          <div className="settings-section-body">
            {SHORTCUTS.filter(s => s.group === group).map(({ id, label }) => {
              const keys = shortcutLabel(id);
              const shown = recording === id ? "Press the new keys…" : keys || "Off";
              return (
                <div className="shortcut-row" key={id}
                  onKeyDown={e => { if (recording === id) record(id, e); }}
                  onBlur={e => {
                    if (e.currentTarget.contains(e.relatedTarget)) return;
                    if (recording === id) stop(); else if (why?.id === id) setWhy(null);
                  }}>
                  <div className="shortcut-line">
                    <span className="settings-row-title">{label}</span>
                    <button className={`btn shortcut-keys ${recording === id ? "recording" : ""}`} aria-label={`${label}: ${shown}`}
                      onClick={e => { e.currentTarget.focus(); setWhy(null); setListening(id); }}>{shown}</button>
                    {keys && <button className="btn" aria-label={`Turn off ${label}`} onClick={() => save(id, null)}>Turn off</button>}
                    {id in custom && <button className="btn" aria-label={`Reset ${label}`} onClick={() => reset(id)}>Reset</button>}
                  </div>
                  {why?.id === id && <div className="shortcut-why" role="alert">{why.text}</div>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <p className="shortcut-note">Alt+1 to 9 goes to a tab. This one can't be changed.</p>
      <button className="btn" onClick={() => { onChange({}); stop(); }}>Reset all</button>
    </>
  );
}
