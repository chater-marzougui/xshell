// The color themes, and everything that is made from the few colors of one.
import type { ITheme } from "@xterm/xterm";
import type { Appearance } from "./appearance";

export type ThemeKind = "dark" | "light";
const ANSI = ["red", "green", "yellow", "blue", "magenta", "cyan"] as const;
export const COLOR_FIELDS = ["background", "foreground", "accent", ...ANSI] as const;
const CODE_FIELDS = ["keyword", "string", "number", "title", "type", "attr", "meta"] as const;
export type CodeColors = Record<(typeof CODE_FIELDS)[number], string>;
// Few enough colors to edit by hand; everything else in the app is made from them.
// `code` is for a theme whose syntax colors don't follow from the others.
export interface Theme extends Record<(typeof COLOR_FIELDS)[number], string> { id: string; name: string; kind: ThemeKind; code?: CodeColors }

// Colors in the order of COLOR_FIELDS, then of CODE_FIELDS, from each theme's official palette.
function theme(id: string, name: string, kind: ThemeKind, colors: string, code?: string): Theme {
  const named = (keys: readonly string[], list: string) => Object.fromEntries(list.split(" ").map((c, i) => [keys[i], `#${c}`]));
  return { id, name, kind, ...named(COLOR_FIELDS, colors), ...(code && { code: named(CODE_FIELDS, code) }) } as Theme;
}

export const THEMES: Theme[] = [
  theme("dark", "Dark", "dark", "1c1c1b faf9f5 c96442 b53333 4a9968 c9a042 3898ec 9a6dd7 4a9999", "b088e0 6cc088 d97757 5ab0f0 c9a042 5ab0f0 6cc0c0"),
  theme("light", "Light", "light", "faf9f5 141413 c96442 b53333 3d7a52 86651a 2a7cc9 7a52b5 377a7a", "7a52b5 3d7a52 b35538 2a6fb3 86651a 2a6fb3 377a7a"),
  theme("dracula", "Dracula", "dark", "282a36 f8f8f2 bd93f9 ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd"),
  theme("mocha", "Catppuccin Mocha", "dark", "1e1e2e cdd6f4 cba6f7 f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5"),
  theme("latte", "Catppuccin Latte", "light", "eff1f5 4c4f69 8839ef d20f39 40a02b df8e1d 1e66f5 ea76cb 179299"),
  theme("tokyo-night", "Tokyo Night", "dark", "1a1b26 c0caf5 7aa2f7 f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff"),
  theme("nord", "Nord", "dark", "2e3440 d8dee9 88c0d0 bf616a a3be8c ebcb8b 81a1c1 b48ead 88c0d0"),
  theme("gruvbox-dark", "Gruvbox Dark", "dark", "282828 ebdbb2 fe8019 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c"),
  theme("gruvbox-light", "Gruvbox Light", "light", "fbf1c7 3c3836 af3a03 9d0006 79740e b57614 076678 8f3f71 427b58"),
  theme("solarized-dark", "Solarized Dark", "dark", "002b36 839496 268bd2 dc322f 859900 b58900 268bd2 d33682 2aa198"),
  theme("solarized-light", "Solarized Light", "light", "fdf6e3 657b83 268bd2 dc322f 859900 b58900 268bd2 d33682 2aa198"),
  theme("one-dark", "One Dark", "dark", "282c34 abb2bf 528bff e06c75 98c379 e5c07b 61afef c678dd 56b6c2"),
  theme("rose-pine", "Rosé Pine", "dark", "191724 e0def4 c4a7e7 eb6f92 31748f f6c177 9ccfd8 c4a7e7 ebbcba"),
  // Night Owl and Light Owl: Copyright (c) 2018 Sarah Drasner, MIT License
  // (github.com/sdras/night-owl-vscode-theme).
  theme("night-owl", "Night Owl", "dark", "011627 d6deeb 7e57c2 ef5350 22da6e c5e478 82aaff c792ea 21c7a8", "c792ea ecc48d f78c6c 82aaff ffcb8b c5e478 7fdbca"),
  theme("light-owl", "Light Owl", "light", "fbfbfb 403f53 2aa298 de3d3b 08916a e0af02 288ed7 d6438a 2aa298", "994cc3 4876d6 aa0982 4876d6 111111 4876d6 0c969b"),
];

// ── Color math ───────────────────────────────────────────────────────
const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => { const to = rgb(b); return "#" + rgb(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
const alpha = (hex: string, a: number) => `rgba(${rgb(hex).join(", ")}, ${a})`;
const luminance = (hex: string) => rgb(hex).map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
export const isLight = (color: string) => HEX.test(color) && contrast(color, "#000000") > contrast(color, "#ffffff");
// White on a color, unless it would be too faint there.
export const onColor = (color: string) => contrast("#ffffff", color) >= 3.8 ? "#ffffff" : "#141413";

// `color`, moved towards white or black until it can be read on all of `backgrounds`.
function readable(color: string, backgrounds: string[], ratio: number): string {
  const worst = (c: string) => Math.min(...backgrounds.map(bg => contrast(c, bg)));
  const end = worst("#ffffff") > worst("#000000") ? "#ffffff" : "#000000";
  for (let t = 0; t < 1; t += 0.04) { const c = mix(color, end, t); if (worst(c) >= ratio) return c; }
  return end;
}

// ── The app's colors ─────────────────────────────────────────────────
// Dark and Light are the looks xshell always had: written out, not derived.
const OWN: Record<string, Record<string, string>> = Object.fromEntries(Object.entries({
  dark: "141413 1c1c1b 242422 2a2a28 32322f 3a3a37 faf9f5 b0aea5 87867f 5e5d59 c2bfba 2a2a28 30302e 3a3a37 3898ec b53333 23a55a d97757",
  light: "f5f4ed faf9f5 ffffff faf9f5 f0eee6 e8e6dc 141413 4d4c48 5e5d59 87867f 87867f f0eee6 e8e6dc d1cfc5 3898ec b53333 23a55a d97757",
}).map(([id, colors]) => [id, Object.fromEntries(colors.split(" ").map((c, i) => [
  ["--bg-deep", "--bg-surface", "--bg-elevated", "--bg-card", "--bg-hover", "--bg-active", "--text-primary", "--text-secondary", "--text-tertiary", "--text-muted", "--icon-bright",
    "--border-subtle", "--border-default", "--border-strong", "--focus-ring", "--error", "--success", "--error-text"][i], `#${c}`]))]));

function derived(t: Theme): Record<string, string> {
  const dark = t.kind === "dark", bg = t.background, fg = t.foreground;
  const toFg = (amount: number) => mix(bg, fg, amount);
  const deep = mix(bg, "#000000", dark ? 0.27 : 0.03), active = toFg(dark ? 0.14 : 0.09);
  const surfaces = [bg, deep, active];
  const primary = readable(fg, surfaces, 7);
  const dim = (amount: number, ratio: number) => readable(mix(primary, bg, amount), surfaces, ratio);
  const secondary = dim(0.3, 4.5), tertiary = dim(0.45, 3);
  return {
    "--bg-deep": deep, "--bg-surface": bg,
    "--bg-elevated": dark ? toFg(0.04) : mix(bg, "#ffffff", 0.6), "--bg-card": dark ? toFg(0.07) : bg,
    "--bg-hover": toFg(dark ? 0.1 : 0.05), "--bg-active": active,
    "--text-primary": primary, "--text-secondary": secondary, "--text-tertiary": tertiary, "--text-muted": mix(primary, bg, 0.62),
    "--icon-bright": dark ? secondary : tertiary,
    "--border-subtle": toFg(dark ? 0.07 : 0.06), "--border-default": toFg(dark ? 0.1 : 0.11), "--border-strong": toFg(dark ? 0.17 : 0.2),
    "--focus-ring": t.blue, "--error": t.red, "--success": t.green, "--error-text": readable(t.red, [bg], 3.5),
  };
}

const accentOf = (t: Theme, accent: string | null) => accent && HEX.test(accent) ? accent.toLowerCase() : t.accent;

function codeColors(t: Theme): CodeColors {
  const own = (color: string) => readable(color, [t.background], 3.5);
  return t.code ?? { keyword: own(t.magenta), string: own(t.green), number: own(mix(t.red, t.yellow, 0.5)), title: own(t.blue), type: own(t.yellow), attr: own(t.blue), meta: own(t.cyan) };
}

export function cssVars(t: Theme, accent: string | null): Record<string, string> {
  const color = accentOf(t, accent), on = onColor(color), own = OWN[t.id];
  const base = own ?? derived(t), code = codeColors(t);
  return {
    ...base,
    "--accent-terracotta": color,
    // The hover shade: xshell's own pair as it was, any other made from the accent.
    "--accent-coral": own && color === t.accent ? "#d97757" : t.kind === "dark" ? mix(color, "#ffffff", 0.14) : mix(color, "#000000", 0.1),
    "--accent-terracotta-dim": alpha(color, 0.15),
    "--on-accent": on, "--on-error": own ? "#ffffff" : onColor(t.red), "--on-success": own ? "#ffffff" : onColor(t.green),
    ...Object.fromEntries(CODE_FIELDS.map(k => [`--code-${k}`, code[k]])),
  };
}

// ── Terminal ─────────────────────────────────────────────────────────
// xshell's two terminal palettes. ANSI "white" is a dark gray on the light one, so that
// white text doesn't disappear into the background.
const TERMINAL: Record<string, ITheme> = {
  dark: {
    background: "#1c1c1b", foreground: "#faf9f5", cursorAccent: "#141413", selectionForeground: "#faf9f5",
    black: "#30302e", red: "#b53333", green: "#4a9968", yellow: "#c96442", blue: "#3898ec", magenta: "#9a6dd7", cyan: "#4a9999", white: "#b0aea5",
    brightBlack: "#5e5d59", brightRed: "#d97757", brightGreen: "#6cc088", brightYellow: "#d97757", brightBlue: "#5ab0f0", brightMagenta: "#b088e0", brightCyan: "#6cc0c0", brightWhite: "#faf9f5",
  },
  light: {
    background: "#faf9f5", foreground: "#141413", cursorAccent: "#faf9f5", selectionForeground: "#141413",
    black: "#141413", red: "#b53333", green: "#3d7a52", yellow: "#c96442", blue: "#2a7cc9", magenta: "#7a52b5", cyan: "#377a7a", white: "#5e5d59",
    brightBlack: "#87867f", brightRed: "#d97757", brightGreen: "#4a9968", brightYellow: "#b35538", brightBlue: "#3898ec", brightMagenta: "#9a6dd7", brightCyan: "#4a9999", brightWhite: "#141413",
  },
};

function derivedTerminal(t: Theme): ITheme {
  const dark = t.kind === "dark", bg = t.background, fg = t.foreground;
  const bright = Object.fromEntries(ANSI.map(k => [`bright${k[0].toUpperCase()}${k.slice(1)}`, mix(t[k], dark ? "#ffffff" : "#000000", 0.15)]));
  return {
    background: bg, foreground: fg, cursorAccent: bg, selectionForeground: fg,
    ...Object.fromEntries(ANSI.map(k => [k, t[k]])), ...bright,
    black: dark ? mix(bg, fg, 0.15) : fg, white: mix(fg, bg, dark ? 0.15 : 0.25),
    brightBlack: readable(mix(fg, bg, 0.55), [bg], 2.5), brightWhite: dark ? mix(fg, "#ffffff", 0.3) : fg,
  };
}

export function terminalPalette(t: Theme, accent: string | null): ITheme {
  const color = accentOf(t, accent);
  return { ...(TERMINAL[t.id] ?? derivedTerminal(t)), cursor: color, selectionBackground: alpha(color, t.kind === "dark" ? 0.3 : 0.22) };
}

// The terminal background setting always holds a color; these two mean that none was picked.
export const TERM_BG_DEFAULTS = ["#1c1c1b", "#faf9f5"];
export const isOwnBackground = (stored: string) => !TERM_BG_DEFAULTS.includes(stored.toLowerCase());
export const terminalBackground = (palette: ITheme, stored: string): ITheme => isOwnBackground(stored) ? { ...palette, background: stored } : palette;

// Marks of "find in terminal"; xterm wants #rrggbb.
export function findColors(t: Theme, accent: string | null) {
  const color = accentOf(t, accent);
  return {
    matchBackground: t.id === "dark" ? "#5c4a1e" : mix(t.background, t.yellow, 0.35), matchOverviewRuler: t.id === "dark" ? "#e0af68" : t.yellow,
    activeMatchBackground: color, activeMatchColorOverviewRuler: color,
  };
}

// ── Choosing and importing ───────────────────────────────────────────
// Why `value` is not a theme, or null when it is one.
function problem(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "This is not a theme file.";
  const t = value as Record<string, unknown>;
  if (typeof t.name !== "string" || !t.name.trim()) return "The theme has no name.";
  if (t.name.length > 60) return "The theme's name is too long.";
  if (t.kind !== "dark" && t.kind !== "light") return "The theme must say if it is light or dark.";
  const bad = (from: unknown, key: string) => { const v = (from as Record<string, unknown> | null)?.[key]; return typeof v !== "string" || !HEX.test(v); };
  const color = COLOR_FIELDS.find(k => bad(t, k)) ?? (t.code === undefined ? undefined : CODE_FIELDS.filter(k => bad(t.code, k)).map(k => `code.${k}`)[0]);
  return color ? `"${color}" must be a color like #1a2b3c.` : null;
}

export function readTheme(json: unknown): Theme | string {
  const why = problem(json);
  if (why) return why;
  const from = json as Theme;
  const lower = <K extends string>(keys: readonly K[], colors: Record<K, string>) => Object.fromEntries(keys.map(k => [k, colors[k].toLowerCase()])) as Record<K, string>;
  return { id: `custom-${crypto.randomUUID()}`, name: from.name.trim(), kind: from.kind, ...lower(COLOR_FIELDS, from), ...(from.code && { code: lower(CODE_FIELDS, from.code) }) };
}

export const defaultTheme = (kind: ThemeKind): Theme => THEMES[kind === "dark" ? 0 : 1];
// The user's own are from settings.json, which may hold anything.
export const ownThemes = (a: Appearance): Theme[] => a.customThemes.filter(t => !problem(t) && typeof t.id === "string");

export function activeTheme(a: Appearance, systemIsDark: boolean): Theme {
  const kind: ThemeKind = systemIsDark ? "dark" : "light";
  const id = a.followSystem ? (systemIsDark ? a.darkThemeId : a.lightThemeId) : a.themeId;
  return [...THEMES, ...ownThemes(a)].find(t => t.id === id) ?? defaultTheme(a.followSystem ? kind : "dark");
}
