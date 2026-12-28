import { expect, test } from "vitest";
import { activeTheme, contrast, cssVars, findColors, readTheme, terminalBackground, terminalPalette, THEMES, onColor, type Theme } from "./themes";
import { DEFAULTS } from "./appearance";

const byId = (id: string) => THEMES.find(t => t.id === id)!;
const DARK = {
  "--bg-deep": "#141413", "--bg-surface": "#1c1c1b", "--bg-elevated": "#242422", "--bg-card": "#2a2a28", "--bg-hover": "#32322f", "--bg-active": "#3a3a37",
  "--text-primary": "#faf9f5", "--text-secondary": "#b0aea5", "--text-tertiary": "#87867f", "--text-muted": "#5e5d59", "--icon-bright": "#c2bfba",
  "--accent-terracotta": "#c96442", "--accent-coral": "#d97757", "--accent-terracotta-dim": "rgba(201, 100, 66, 0.15)",
  "--border-subtle": "#2a2a28", "--border-default": "#30302e", "--border-strong": "#3a3a37",
  "--focus-ring": "#3898ec", "--error": "#b53333", "--success": "#23a55a", "--error-text": "#d97757",
  "--on-accent": "#ffffff", "--on-error": "#ffffff", "--on-success": "#ffffff",
  "--code-keyword": "#b088e0", "--code-string": "#6cc088", "--code-number": "#d97757", "--code-title": "#5ab0f0", "--code-type": "#c9a042", "--code-attr": "#5ab0f0", "--code-meta": "#6cc0c0",
};
const LIGHT = {
  ...DARK,
  "--bg-deep": "#f5f4ed", "--bg-surface": "#faf9f5", "--bg-elevated": "#ffffff", "--bg-card": "#faf9f5", "--bg-hover": "#f0eee6", "--bg-active": "#e8e6dc",
  "--text-primary": "#141413", "--text-secondary": "#4d4c48", "--text-tertiary": "#5e5d59", "--text-muted": "#87867f", "--icon-bright": "#87867f",
  "--border-subtle": "#f0eee6", "--border-default": "#e8e6dc", "--border-strong": "#d1cfc5",
  "--code-keyword": "#7a52b5", "--code-string": "#3d7a52", "--code-number": "#b35538", "--code-title": "#2a6fb3", "--code-type": "#86651a", "--code-attr": "#2a6fb3", "--code-meta": "#377a7a",
};

test.each([["dark", DARK], ["light", LIGHT]])("the %s theme is exactly the look there was", (id, vars) => {
  expect(cssVars(byId(id), null)).toEqual(vars);
});

test("an accent takes the place of the theme's own", () => {
  const vars = cssVars(byId("dark"), "#3498DB");
  expect(vars["--accent-terracotta"]).toBe("#3498db");
  expect(vars["--accent-terracotta-dim"]).toBe("rgba(52, 152, 219, 0.15)");
  expect(vars["--accent-coral"]).not.toBe("#d97757");
  expect(vars["--bg-surface"]).toBe("#1c1c1b");
  expect(cssVars(byId("dark"), "nonsense")["--accent-terracotta"]).toBe("#c96442");
});

test("all the themes asked for are there", () => {
  expect(THEMES.map(t => t.name)).toEqual(["Dark", "Light", "Dracula", "Catppuccin Mocha", "Catppuccin Latte", "Tokyo Night", "Nord", "Gruvbox Dark", "Gruvbox Light", "Solarized Dark", "Solarized Light", "One Dark", "Rosé Pine", "Night Owl", "Light Owl"]);
  expect(new Set(THEMES.map(t => t.id)).size).toBe(THEMES.length);
  THEMES.forEach(t => expect(typeof readTheme(t)).toBe("object"));
});

test.each(THEMES.map(t => [t.name, t] as const))("text is readable in %s", (_, theme) => {
  const vars = cssVars(theme, null);
  for (const bg of ["--bg-surface", "--bg-deep", "--bg-active"]) {
    expect(contrast(vars["--text-primary"], vars[bg])).toBeGreaterThanOrEqual(7);
    expect(contrast(vars["--text-secondary"], vars[bg])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars["--text-tertiary"], vars[bg])).toBeGreaterThanOrEqual(3);
  }
});

test("text on any accent can be read", () => {
  const steps = ["00", "33", "66", "99", "cc", "ff"];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const color = `#${r}${g}${b}`;
    expect(contrast(onColor(color), color)).toBeGreaterThanOrEqual(3.8);
    expect(cssVars(byId("nord"), color)["--on-accent"]).toBe(onColor(color));
  }
});

test("Night Owl keeps its own code colors", () => {
  const owl = cssVars(byId("night-owl"), null);
  expect([owl["--code-keyword"], owl["--code-string"], owl["--code-number"], owl["--code-title"], owl["--code-type"]]).toEqual(["#c792ea", "#ecc48d", "#f78c6c", "#82aaff", "#ffcb8b"]);
  const light = cssVars(byId("light-owl"), null);
  expect([light["--code-keyword"], light["--code-string"], light["--code-number"]]).toEqual(["#994cc3", "#4876d6", "#aa0982"]);
});

test("the dark and light terminals are as they were", () => {
  const dark = terminalPalette(byId("dark"), null);
  expect(dark).toMatchObject({ background: "#1c1c1b", foreground: "#faf9f5", cursor: "#c96442", cursorAccent: "#141413", selectionBackground: "rgba(201, 100, 66, 0.3)", selectionForeground: "#faf9f5", black: "#30302e", yellow: "#c96442", brightWhite: "#faf9f5" });
  const light = terminalPalette(byId("light"), null);
  expect(light).toMatchObject({ background: "#faf9f5", foreground: "#141413", selectionBackground: "rgba(201, 100, 66, 0.22)", black: "#141413", green: "#3d7a52", brightBlack: "#87867f", brightWhite: "#141413" });
  expect(terminalPalette(byId("dark"), "#3498db")).toEqual({ ...dark, cursor: "#3498db", selectionBackground: "rgba(52, 152, 219, 0.3)" });
});

test.each(THEMES.map(t => [t.name, t] as const))("the terminal of %s has every color", (_, theme) => {
  const palette = terminalPalette(theme, null) as Record<string, string>;
  const names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  for (const key of ["background", "foreground", "cursor", "cursorAccent", "selectionBackground", "selectionForeground", ...names, ...names.map(n => `bright${n[0].toUpperCase()}${n.slice(1)}`)]) expect(palette[key], key).toMatch(/^(#[0-9a-f]{6}|rgba\()/);
  for (const value of Object.values(findColors(theme, null))) expect(value).toMatch(/^#[0-9a-f]{6}$/);
});

test("a background the user picked stays over any theme; a default one means the theme's", () => {
  const palette = terminalPalette(byId("nord"), null);
  expect(terminalBackground(palette, "#002b36")).toEqual({ ...palette, background: "#002b36" });
  for (const stored of ["#1c1c1b", "#faf9f5", "#FAF9F5"]) expect(terminalBackground(palette, stored)).toEqual(palette);
});

test("the theme that is on", () => {
  const mine: Theme = { ...byId("nord"), id: "custom-1", name: "Mine" };
  const a = { ...DEFAULTS, themeId: "custom-1", customThemes: [mine] };
  expect(activeTheme(a, true).name).toBe("Mine");
  expect(activeTheme({ ...a, themeId: "gone" }, false).id).toBe("dark");
  const follow = { ...DEFAULTS, followSystem: true, lightThemeId: "latte", darkThemeId: "dracula", themeId: "nord" };
  expect(activeTheme(follow, false).id).toBe("latte");
  expect(activeTheme(follow, true).id).toBe("dracula");
  expect(activeTheme({ ...follow, lightThemeId: "gone" }, false).id).toBe("light");
  // What is in settings.json may be anything.
  expect(activeTheme({ ...a, customThemes: [null, { id: "custom-1" }] as unknown as Theme[] }, true).id).toBe("dark");
});

test("an imported theme is checked, and gets a new id", () => {
  const file = { ...byId("night-owl"), extra: 1 };
  const first = readTheme(file) as Theme, second = readTheme(file) as Theme;
  expect(first.id).not.toBe("night-owl");
  expect(first.id).not.toBe(second.id);
  expect(first).toEqual({ ...byId("night-owl"), id: first.id });
  expect(readTheme({ ...file, red: "#ABCDEF" })).toMatchObject({ red: "#abcdef" });
  expect(readTheme([1])).toBe("This is not a theme file.");
  expect(readTheme(null)).toBe("This is not a theme file.");
  expect(readTheme({ ...file, name: "  " })).toBe("The theme has no name.");
  expect(readTheme({ ...file, name: "x".repeat(61) })).toBe("The theme's name is too long.");
  expect(readTheme({ ...file, kind: "blue" })).toBe("The theme must say if it is light or dark.");
  expect(readTheme({ ...file, cyan: "red" })).toBe('"cyan" must be a color like #1a2b3c.');
  expect(readTheme({ ...file, blue: undefined })).toBe('"blue" must be a color like #1a2b3c.');
  expect(readTheme({ ...file, code: { keyword: "#000000" } })).toBe('"code.string" must be a color like #1a2b3c.');
  expect(readTheme({ ...file, code: 3 })).toBe('"code.keyword" must be a color like #1a2b3c.');
});
