import { useEffect, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Check, Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Section, SettingRow, Toggle } from "../SettingsView";
import { ColorPicker } from "../ColorPicker";
import { ConfirmDialog } from "../ConfirmDialog";
import { setPreview, useActiveTheme } from "../../hooks/useTheme";
import { getAppearance, setAppearance, useAppearance, type Appearance } from "../../lib/appearance";
import { COLOR_FIELDS, THEMES, contrast, cssVars, defaultTheme, ownThemes, readTheme, terminalPalette, type Theme, type ThemeKind } from "../../lib/themes";
import "../../styles/themes.css";

const MAX_FILE = 64 * 1024; // as save_theme_file in Rust
const FILTERS = [{ name: "Theme", extensions: ["json"] }];
const LABELS: Record<(typeof COLOR_FIELDS)[number], string> = { background: "Background", foreground: "Text", accent: "Accent", red: "Red", green: "Green", yellow: "Yellow", blue: "Blue", magenta: "Magenta", cyan: "Cyan" };
const HEX = /^#?([0-9a-f]{6})$/i;

// The light and dark slots never keep a theme of the other kind, or one that is gone (kind null).
const slots = (a: Appearance, id: string, kind: ThemeKind | null): Partial<Appearance> => ({
  ...(a.lightThemeId === id && kind !== "light" && { lightThemeId: "light" }),
  ...(a.darkThemeId === id && kind !== "dark" && { darkThemeId: "dark" }),
});
const picked = (a: Appearance, t: Theme): Partial<Appearance> => !a.followSystem ? { themeId: t.id } : t.kind === "dark" ? { darkThemeId: t.id } : { lightThemeId: t.id };

// Adds or replaces one of the user's own themes, and turns it on.
function keep(theme: Theme, change: Partial<Appearance> = {}) {
  const a = getAppearance(), had = a.customThemes.some(t => t.id === theme.id);
  const customThemes = had ? a.customThemes.map(t => t.id === theme.id ? theme : t) : [...a.customThemes, theme];
  setAppearance({ ...change, customThemes, ...slots(a, theme.id, theme.kind), ...picked(a, theme) });
}
function remove(theme: Theme) {
  const a = getAppearance();
  setAppearance({ customThemes: a.customThemes.filter(t => t.id !== theme.id), ...slots(a, theme.id, null), ...(a.themeId === theme.id && { themeId: defaultTheme(theme.kind).id }) });
}

async function exportTheme({ id: _, ...theme }: Theme) {
  const path = await save({ defaultPath: `${theme.name.replace(/[\\/:*?"<>|]/g, "-")}.json`, filters: FILTERS });
  if (path) await invoke("save_theme_file", { path, content: JSON.stringify(theme, null, 2) });
}
async function importTheme(): Promise<string | null> {
  const path = await open({ multiple: false, filters: FILTERS });
  if (typeof path !== "string") return null;
  const text = await invoke<string>("read_text_file", { path });
  if (text.length > MAX_FILE) return "That file is too big for a theme.";
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* readTheme says it */ }
  const theme = readTheme(json);
  if (typeof theme === "string") return theme;
  keep(theme);
  return null;
}

function Card({ theme, group, checked, onPick }: { theme: Theme; group: string; checked: boolean; onPick: () => void }) {
  const ansi = terminalPalette(theme, null);
  return (
    <label className="theme-card">
      <input type="radio" name={group} checked={checked} onChange={onPick} />
      <div className="theme-card-preview" style={cssVars(theme, null) as CSSProperties} aria-hidden="true">
        <span className="theme-card-line" /><span className="theme-card-line theme-card-line-dim" /><span className="theme-card-accent" />
        <span className="theme-card-dots">{[ansi.red, ansi.green, ansi.yellow, ansi.blue, ansi.magenta].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
      </div>
      <span className="theme-card-title"><span className="theme-card-name">{theme.name}</span>{checked && <Check size={12} aria-hidden="true" />}</span>
    </label>
  );
}

function HexField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <input className="theme-hex" aria-label={`${label} hex`} value={text} spellCheck={false} maxLength={7}
    onBlur={() => setText(value)}
    onChange={e => { setText(e.target.value); const hex = HEX.exec(e.target.value.trim()); if (hex) onChange(`#${hex[1].toLowerCase()}`); }} />;
}

// Every change shows in the whole app; nothing is kept before Save.
function Editor({ start, onClose }: { start: Theme; onClose: () => void }) {
  const [draft, setDraft] = useState(start);
  useEffect(() => { setPreview(draft); }, [draft]);
  useEffect(() => () => setPreview(null), []);
  const change = (part: Partial<Theme>) => {
    const next = { ...draft, ...part };
    // Its own code colors were chosen for the background it came with.
    if (part.kind || part.background) delete next.code;
    setDraft(next);
  };
  const name = draft.name.trim();
  return (
    <div className="theme-editor" role="group" aria-label="Own theme" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <label className="theme-field"><span>Name</span><input className="theme-name" aria-label="Name" value={draft.name} maxLength={60} autoFocus onChange={e => change({ name: e.target.value })} /></label>
      <label className="theme-field"><span>Light or dark</span>
        <select className="settings-select" value={draft.kind} onChange={e => change({ kind: e.target.value as ThemeKind })}><option value="dark">Dark</option><option value="light">Light</option></select>
      </label>
      {COLOR_FIELDS.map(field => (
        <div className="theme-field" key={field}>
          <span>{LABELS[field]}</span>
          <div className="settings-color-row">
            <input type="color" className="settings-color-input" aria-label={LABELS[field]} value={draft[field]} onChange={e => change({ [field]: e.target.value })} />
            <HexField label={LABELS[field]} value={draft[field]} onChange={color => change({ [field]: color })} />
          </div>
        </div>
      ))}
      {contrast(draft.foreground, draft.background) < 4.5 && <div className="theme-warning" role="alert">Text would be hard to read on this background.</div>}
      <div className="theme-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!name} onClick={() => { keep({ ...draft, name }, { accent: null }); onClose(); }}>Save</button>
      </div>
    </div>
  );
}

export function ThemeSettings() {
  const appearance = useAppearance();
  const { theme, accent } = useActiveTheme();
  const [editing, setEditing] = useState<Theme | null>(null);
  const [deleting, setDeleting] = useState<Theme | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { followSystem } = appearance, own = ownThemes(appearance);

  const follow = (on: boolean) => setAppearance(on ? { followSystem: true, ...picked({ ...appearance, followSystem: true }, theme) } : { followSystem: false, themeId: theme.id });
  const make = () => setEditing({ ...theme, id: `custom-${crypto.randomUUID()}`, name: `${theme.name} copy`.slice(0, 60), accent: (accent ?? theme.accent).toLowerCase() });
  const attempt = (job: Promise<string | null | void>) => { setError(null); job.then(why => setError(why ?? null), e => setError(String(e))); };

  const grid = (label: string, kind: ThemeKind | null, selected: string) => (
    <div className="theme-group">
      {kind && <div className="theme-group-label">{label}</div>}
      <div className="theme-grid" role="radiogroup" aria-label={label}>
        {[...THEMES, ...own].filter(t => !kind || t.kind === kind).map(t => (
          <div className="theme-cell" key={t.id}>
            <Card theme={t} group={label} checked={t.id === selected} onPick={() => setAppearance(kind === "light" ? { lightThemeId: t.id } : kind === "dark" ? { darkThemeId: t.id } : { themeId: t.id })} />
            {own.includes(t) && (
              <div className="theme-card-actions">
                <button className="btn btn-ghost" aria-label={`Edit ${t.name}`} title="Edit" onClick={() => setEditing(t)}><Pencil size={12} /></button>
                <button className="btn btn-ghost" aria-label={`Export ${t.name}`} title="Export" onClick={() => attempt(exportTheme(t))}><Upload size={12} /></button>
                <button className="btn btn-ghost" aria-label={`Delete ${t.name}`} title="Delete" onClick={() => setDeleting(t)}><Trash2 size={12} /></button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Section title="Theme" description="Colors of the whole app, terminals included.">
      {editing ? <Editor start={editing} onClose={() => setEditing(null)} /> : (
        <>
          <SettingRow title="Follow Windows" description="Switches with the light or dark mode of your PC">
            <Toggle label="Follow Windows" checked={followSystem} onChange={follow} />
          </SettingRow>
          {followSystem
            ? <>{grid("For light mode", "light", appearance.lightThemeId)}{grid("For dark mode", "dark", appearance.darkThemeId)}</>
            : grid("Theme", null, theme.id)}
          <div className="theme-actions">
            <button className="btn" onClick={make}><Plus size={12} /> Make your own</button>
            <button className="btn" onClick={() => attempt(importTheme())}><Download size={12} /> Import…</button>
          </div>
          {error && <div className="theme-warning" role="alert">{error}</div>}
          <div className="theme-accent" style={{ "--theme-accent": theme.accent } as CSSProperties}>
            <ColorPicker label="Accent color" value={appearance.accent ?? undefined} onChange={color => setAppearance({ accent: color ?? null })} />
          </div>
        </>
      )}
      {deleting && <ConfirmDialog title={`Delete "${deleting.name}"?`} confirm="Delete" danger onCancel={() => setDeleting(null)} onConfirm={() => { remove(deleting); setDeleting(null); }} />}
    </Section>
  );
}
