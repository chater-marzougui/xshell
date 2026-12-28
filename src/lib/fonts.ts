// The font of terminals and code: the one chosen in Settings → Appearance, with an installed Nerd
// Font (best glyph coverage for agent logos, powerline bits and status-line icons) and the bundled
// "JetBrains Mono" behind it, so the render never depends on the monospace the OS happens to ship.
import { getAppearance, subscribe } from "./appearance";
import "../styles/fonts.css";

const NERD_FONT_CANDIDATES = [
  "JetBrainsMono Nerd Font",
  "JetBrainsMono Nerd Font Mono",
  "JetBrainsMonoNL Nerd Font",
  "FiraCode Nerd Font",
  "FiraCode Nerd Font Mono",
  "MesloLGS NF",
  "MesloLGM Nerd Font",
  "Hack Nerd Font",
  "Hack Nerd Font Mono",
  "CaskaydiaCove Nerd Font",
  "CaskaydiaMono Nerd Font",
  "Iosevka Nerd Font",
  "Iosevka Term Nerd Font",
  "SauceCodePro Nerd Font",
  "Hasklug Nerd Font",
];

// Bundled JetBrains Mono leads the non-Nerd fallback chain; the rest are OS defaults.
const FALLBACK_CHAIN = '"JetBrains Mono", Consolas, "Cascadia Mono", SFMono-Regular, Menlo, monospace';

// In the order shown. Each is in styles/fonts.css, but for Consolas, which is Windows's own.
export const FONTS = [
  { id: "jetbrains-mono", name: "JetBrains Mono", family: "JetBrains Mono" },
  { id: "fira-code", name: "Fira Code", family: "Fira Code" },
  { id: "cascadia-code", name: "Cascadia Code", family: "Cascadia Code Bundled" },
  { id: "source-code-pro", name: "Source Code Pro", family: "Source Code Pro" },
  { id: "ibm-plex-mono", name: "IBM Plex Mono", family: "IBM Plex Mono" },
  { id: "geist-mono", name: "Geist Mono", family: "Geist Mono" },
  { id: "victor-mono", name: "Victor Mono", family: "Victor Mono" },
  { id: "roboto-mono", name: "Roboto Mono", family: "Roboto Mono" },
  { id: "consolas", name: "Consolas", family: "Consolas" },
];
const chosen = (id: string | null) => FONTS.find(f => f.id === id);

// document.fonts.check() says yes to names the PC does not have, so compare widths instead.
function installed(name: string): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return false;
  const width = (family: string) => { context.font = `72px ${family}`; return context.measureText("mmmmmmmmlli0O").width; };
  return ["serif", "sans-serif"].some(generic => width(`"${name}", ${generic}`) !== width(generic));
}

export const availableFonts = () => FONTS.filter(f => f.id !== "consolas" || installed("Consolas"));

let nerd: string | null | undefined;

export function fontStack(id: string | null): string {
  if (nerd === undefined) nerd = NERD_FONT_CANDIDATES.find(installed) ?? null;
  const font = chosen(id);
  return [font && `"${font.family}"`, nerd && `"${nerd}"`, FALLBACK_CHAIN].filter(Boolean).join(", ");
}

// A character of each subset: load() fetches only the files that the text needs.
const SUBSETS = "aŁЯα─⠋";

// Resolves once xterm can measure the font, and JetBrains Mono behind it.
export async function loadFont(id: string | null): Promise<void> {
  if (!document.fonts?.load) return;
  const families = new Set(["JetBrains Mono", chosen(id)?.family ?? "JetBrains Mono"]);
  await Promise.allSettled([...families].flatMap(family => [400, 700].map(weight => document.fonts.load(`${weight} 14px "${family}"`, SUBSETS))));
}

// Puts the chosen font on a terminal. xterm measures the cell when the family changes, so only
// after loading; `after` is for what depends on the cell size.
export async function showFont(term: { options: { fontFamily?: string } }, after?: () => void): Promise<void> {
  const id = getAppearance().font;
  await loadFont(id);
  if (getAppearance().font !== id) return; // another was chosen meanwhile, and will be shown
  term.options.fontFamily = fontStack(id);
  after?.();
}

// Code (viewer, editor, diffs, Markdown) follows through --font-mono. Automatic keeps App.css's.
function showCodeFont() {
  const id = getAppearance().font, style = document.documentElement.style;
  if (chosen(id)) style.setProperty("--font-mono", fontStack(id));
  else style.removeProperty("--font-mono");
}
if (typeof document !== "undefined") { subscribe(showCodeFont); showCodeFont(); }
