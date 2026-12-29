// How agents change the look: they write a change file, xshell checks it and applies what is
// right (src-tauri/src/look.rs has the files, agent-look.md tells agents the format).
import type { ProjectSettings } from "../types";
import type { Appearance } from "./appearance";
import { BUILT_IN, type CustomAnimation, type importAnimation } from "./animations";
import { FONTS } from "./fonts";
import { STRENGTH as COLOR_STRENGTH } from "./projectColor";
import { isOwnBackground, ownThemes, readTheme, TERM_BG_DEFAULTS, THEMES, type Theme } from "./themes";
import { STRENGTH, strengthOf } from "../components/ProjectBackground";
import { putSettings } from "./runCommands";

export interface Terminal { background: string; fontSize: number; fontWeight: number }
export interface LookState { projects: { path: string; name: string }[]; icons: Record<string, ProjectSettings>; appearance: Appearance; terminal: Terminal }
export interface Files { picture: (path: string) => Promise<string>; animation: typeof importAnimation }
// What was there before, only for what was changed.
export interface Undo { projects: Record<string, ProjectSettings>; appearance: Partial<Appearance>; terminal: Partial<Terminal>; added: string[] }
type Obj = Record<string, unknown>;

const LOOK = ["icon", "color", "colorStrength", "customName", "background"] as const;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const isPath = (v: string) => /[\\/]/.test(v);
const keyOf = (path: string) => { const p = path.trim().replace(/(.)[\\/]+$/, "$1"); return (/^[a-z]:|\\/i.test(p) ? p.replace(/\//g, "\\") : p).toLowerCase(); };
const themesOf = (a: Appearance): Theme[] => [...THEMES, ...ownThemes(a)];
const animationsOf = (a: Appearance) => [...BUILT_IN, ...a.customAnimations].map(({ id, name }) => ({ id, name }));
const named = <T extends { id: string; name: string }>(list: T[], v: unknown) => typeof v === "string" ? list.find(t => t.id === v) ?? [...list].reverse().find(t => t.name.toLowerCase() === v.trim().toLowerCase()) : undefined;

export function describeLook({ projects, icons, appearance: a, terminal }: LookState) {
  return {
    projects: projects.map(p => {
      const s = icons[p.path.toLowerCase()] ?? {};
      return { path: p.path, folder: p.name, name: s.customName ?? null, icon: s.icon?.replace(/^img:/, "") || null, color: s.color ?? null, opacity: s.colorStrength ?? null, background: s.background ? { picture: s.background.path, strength: s.background.strength } : null };
    }),
    global: {
      theme: a.themeId, followWindows: a.followSystem, lightTheme: a.lightThemeId, darkTheme: a.darkThemeId, accent: a.accent, font: a.font,
      animationsOff: a.animationsOff, animationSpeed: a.animationSpeed, projectLine: a.projectLine, projectStrength: a.projectStrength,
      terminalBackground: isOwnBackground(terminal.background) ? terminal.background : null, fontSize: terminal.fontSize, fontWeight: terminal.fontWeight,
    },
    available: { themes: themesOf(a).map(({ id, name, kind }) => ({ id, name, kind })), fonts: FONTS.map(({ id, name }) => ({ id, name })), animations: animationsOf(a) },
  };
}

// One checked value: `set` with what to store (undefined = the default), or why not.
type Checked = { set: unknown } | { why: string };
const within = (min: number, max: number) => (v: unknown): Checked => typeof v === "number" && v >= min && v <= max ? { set: v } : { why: `must be a number from ${min} to ${max}` };
const yesNo = (v: unknown): Checked => typeof v === "boolean" ? { set: v } : { why: "must be true or false" };
const color = (v: unknown): Checked => isColor(v) ? { set: v.toLowerCase() } : { why: "must be a color like #1a2b3c" };

export async function applyLook(change: unknown, now: () => LookState, files: Files): Promise<{ next: LookState; undo: Undo; done: string[]; problems: string[] }> {
  const problems: string[] = [], done: string[] = [], undo: Undo = { projects: {}, appearance: {}, terminal: {}, added: [] };
  const KNOWN = ["projects", "global", "newThemes", "newAnimations"];
  if (!isObj(change) || !KNOWN.some(k => k in change)) return { next: now(), undo, done, problems: [`The change must be an object with at least one of: ${KNOWN.join(", ")}.`] };
  const unknown = (from: Obj, known: string[], where: string) => { for (const k of Object.keys(from)) if (!known.includes(k)) problems.push(`${where}${k}: is not something that can be changed.`); };
  unknown(change, KNOWN, "");
  const part = (key: string): Obj => { const v = change[key]; if (v === undefined || isObj(v)) return v ?? {}; problems.push(`${key}: must be an object.`); return {}; };
  const list = (key: string): unknown[] => { const v = change[key]; if (v === undefined || Array.isArray(v)) return v ?? []; problems.push(`${key}: must be a list.`); return []; };

  // Files first: they take time, and the rest must go on what the look is after that.
  const kept = new Map<string, string | Error>();
  const keep = async (v: unknown) => {
    if (typeof v !== "string" || !isPath(v) || kept.has(v)) return;
    kept.set(v, await files.picture(v).catch(e => new Error(String(e))));
  };
  const wanted = part("projects");
  for (const p of Object.values(wanted)) if (isObj(p)) { await keep(p.icon); await keep(isObj(p.background) ? p.background.picture : p.background); }
  const newAnimations: CustomAnimation[] = [];
  for (const [i, a] of list("newAnimations").entries()) {
    try {
      if (!isObj(a) || typeof a.file !== "string") throw "needs a file.";
      const frames = a.frames === undefined ? 1 : a.frames;
      if (typeof frames !== "number" || !Number.isInteger(frames) || frames < 1 || frames > 24) throw "frames must be a whole number from 1 to 24.";
      const { id, file, name } = await files.animation(a.file);
      newAnimations.push({ id, file, frames, name: typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 40) : name });
    } catch (e) { problems.push(`newAnimations[${i}]: ${e instanceof Error ? e.message : e}`); }
  }

  const start = now(), appearance: Appearance = { ...start.appearance }, terminal = { ...start.terminal };
  let icons = start.icons;
  const setLook = <K extends keyof Appearance>(key: K, value: Appearance[K]) => { if (!(key in undo.appearance)) undo.appearance[key] = start.appearance[key]; appearance[key] = value; };

  if (newAnimations.length) {
    appearance.customAnimations = [...appearance.customAnimations, ...newAnimations];
    undo.added.push(...newAnimations.map(a => a.id));
    done.push(`New animations: ${newAnimations.map(a => a.name).join(", ")}`);
  }
  for (const [i, t] of list("newThemes").entries()) {
    const theme = readTheme(t);
    if (typeof theme === "string") { problems.push(`newThemes[${i}]: ${theme}`); continue; }
    appearance.customThemes = [...appearance.customThemes, theme];
    undo.added.push(theme.id);
    done.push(`New theme: ${theme.name}`);
  }

  // ── Global ──
  const global = part("global");
  const theme = (kind?: string) => (v: unknown): Checked => {
    const t = named(themesOf(appearance), v);
    return !t ? { why: "no such theme; look.json lists them" } : kind && t.kind !== kind ? { why: `${t.name} is not a ${kind} theme` } : { set: t.id };
  };
  const looks: Record<string, [keyof Appearance, (v: unknown) => Checked, unknown]> = {
    theme: ["themeId", theme(), "dark"], followWindows: ["followSystem", yesNo, false], lightTheme: ["lightThemeId", theme("light"), "light"], darkTheme: ["darkThemeId", theme("dark"), "dark"],
    accent: ["accent", color, null],
    font: ["font", v => { const f = named(FONTS, v); return f ? { set: f.id } : { why: "no such font; look.json lists them" }; }, null],
    animationsOff: ["animationsOff", v => {
      const found = Array.isArray(v) ? v.map(a => named(animationsOf(appearance), a)?.id) : [undefined];
      return found.includes(undefined) ? { why: "must be a list of animations from look.json" } : { set: found };
    }, []],
    animationSpeed: ["animationSpeed", within(0.5, 2), 1], projectLine: ["projectLine", yesNo, true], projectStrength: ["projectStrength", within(COLOR_STRENGTH.min, COLOR_STRENGTH.max), 40],
  };
  const terminals: Record<string, [keyof Terminal, (v: unknown) => Checked, unknown]> = {
    terminalBackground: ["background", color, TERM_BG_DEFAULTS[0]], fontSize: ["fontSize", within(8, 32), 14], fontWeight: ["fontWeight", within(100, 700), 400],
  };
  unknown(global, [...Object.keys(looks), ...Object.keys(terminals)], "global.");
  const changed: string[] = [];
  for (const [name, [key, check, fallback]] of Object.entries({ ...looks, ...terminals })) {
    if (global[name] === undefined) continue;
    const result = global[name] === null ? { set: fallback } : check(global[name]);
    if ("why" in result) { problems.push(`global.${name}: ${result.why}.`); continue; }
    const value = name === "fontWeight" ? Math.round((result.set as number) / 100) * 100 : name === "fontSize" ? Math.round(result.set as number) : result.set;
    if (name in terminals) { undo.terminal[key as "fontSize"] = start.terminal[key as "fontSize"]; terminal[key as "fontSize"] = value as number; }
    else setLook(key as "accent", value as string);
    // Else the theme that was asked for would not be seen.
    if (name === "theme" && global.followWindows === undefined && appearance.followSystem) setLook("followSystem", false);
    changed.push(name);
  }
  if (changed.length) done.push(`Global: ${changed.join(", ")}`);

  // ── Projects ──
  const all = new Map(start.projects.map(p => [p.path.toLowerCase(), p]));
  const picture = (v: unknown): Checked => {
    const file = typeof v === "string" ? kept.get(v) : undefined;
    return file === undefined ? { why: "must be the full path of a picture" } : file instanceof Error ? { why: `${v}: ${file.message}` } : { set: file };
  };
  const checks: Record<string, [(typeof LOOK)[number], (v: unknown, s: ProjectSettings) => Checked]> = {
    name: ["customName", v => typeof v === "string" && v.trim() && v.length <= 60 ? { set: v.trim() } : { why: "must be a text of at most 60 characters" }],
    icon: ["icon", v => {
      if (typeof v === "string" && isPath(v)) { const p = picture(v); return "set" in p ? { set: `img:${p.set}` } : p; }
      if (typeof v === "string" && /^[A-Za-z0-9]{1,4}$/.test(v)) return { set: v.toUpperCase() };
      return typeof v === "string" && v.length <= 16 && /^(\p{Extended_Pictographic}|\p{Regional_Indicator})/u.test(v) ? { set: v } : { why: "must be an emoji, 1 to 4 letters, or the full path of a picture" };
    }],
    color: ["color", color], opacity: ["colorStrength", within(COLOR_STRENGTH.min, COLOR_STRENGTH.max)],
    background: ["background", (v, s) => {
      const from = isObj(v) ? v : { picture: v };
      const strength = from.strength === undefined ? { set: strengthOf(s.background?.strength) } : within(STRENGTH.min, STRENGTH.max)(from.strength);
      if ("why" in strength) return { why: `strength ${strength.why}` };
      const p = from.picture === undefined && s.background ? { set: s.background.path } : picture(from.picture);
      return "set" in p ? { set: { path: p.set, strength: strength.set } } : p;
    }],
  };
  const names = new Set<string>();
  // "*" first, so that a project's own values win.
  for (const [path, value] of Object.entries(wanted).sort(([a], [b]) => Number(b === "*") - Number(a === "*"))) {
    const keys = path === "*" ? [...all.keys()] : [keyOf(path)];
    if (path !== "*" && !all.has(keys[0])) { problems.push(`projects["${path}"]: is not a project in xshell; look.json lists them.`); continue; }
    if (!isObj(value)) { problems.push(`projects["${path}"]: must be an object.`); continue; }
    unknown(value, Object.keys(checks), `projects["${path}"].`);
    const told = new Set<string>();
    for (const key of keys) {
      const entry: ProjectSettings = { ...icons[key] };
      let any = false;
      for (const [name, [field, check]] of Object.entries(checks)) {
        if (value[name] === undefined) continue;
        const result = value[name] === null ? { set: undefined } : check(value[name], entry);
        if ("why" in result) { told.add(`projects["${path}"].${name}: ${result.why}.`); continue; }
        if (result.set === undefined) delete entry[field]; else (entry as Obj)[field] = result.set;
        any = true;
      }
      if (!any) continue;
      undo.projects[key] ??= Object.fromEntries(LOOK.map(f => [f, start.icons[key]?.[f]]));
      icons = putSettings(icons, key, entry);
      names.add(entry.customName || all.get(key)!.name);
    }
    problems.push(...told);
  }
  if (names.size) done.push(`${names.size === 1 ? "Project" : `${names.size} projects`}: ${[...names].join(", ")}`);
  return { next: { ...start, icons, appearance, terminal }, undo, done, problems };
}

// The two of one notice as one: what was there first counts.
export const earliest = (first: Undo, later: Undo): Undo => ({
  projects: { ...later.projects, ...first.projects }, appearance: { ...later.appearance, ...first.appearance },
  terminal: { ...later.terminal, ...first.terminal }, added: [...first.added, ...later.added],
});

export function undoLook(now: LookState, undo: Undo): LookState {
  let icons = now.icons;
  for (const [key, before] of Object.entries(undo.projects)) {
    const entry = { ...icons[key], ...before };
    for (const f of LOOK) if (entry[f] === undefined) delete entry[f];
    icons = putSettings(icons, key, entry);
  }
  const without = <T extends { id: string }>(list: T[]) => list.filter(t => !undo.added.includes(t.id));
  const a = now.appearance;
  return { ...now, icons, terminal: { ...now.terminal, ...undo.terminal }, appearance: { ...a, ...undo.appearance, customThemes: without(a.customThemes), customAnimations: without(a.customAnimations) } };
}
