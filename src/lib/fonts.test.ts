// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));

// What the PC has: a canvas measures a name it does not know like the family behind it.
let onPc: string[] = [];
const context = { font: "", measureText: () => ({ width: onPc.some(n => context.font.includes(`"${n}"`)) ? 100 : context.font.length - context.font.lastIndexOf(" ") }) };
const loads: string[] = [];
let finish: (() => void)[] = [], hold = false;

async function fresh() {
  vi.resetModules();
  return { ...await import("./fonts"), ...await import("./appearance") };
}

beforeEach(() => {
  onPc = []; loads.length = 0; finish = []; hold = false;
  document.documentElement.removeAttribute("style");
  HTMLCanvasElement.prototype.getContext = (() => context) as any;
  Object.defineProperty(document, "fonts", { configurable: true, value: { load: (font: string) => { loads.push(font); return hold ? new Promise<void>(done => finish.push(done)) : Promise.resolve([]); } } });
});

const BASE = '"JetBrains Mono", Consolas, "Cascadia Mono", SFMono-Regular, Menlo, monospace';

test("automatic is an installed Nerd Font, else JetBrains Mono; an unknown id is automatic", async () => {
  expect((await fresh()).fontStack(null)).toBe(BASE);
  onPc = ["Hack Nerd Font"];
  const { fontStack } = await fresh();
  expect(fontStack(null)).toBe(`"Hack Nerd Font", ${BASE}`);
  expect(fontStack("comic-sans")).toBe(fontStack(null));
});

test("the chosen font is first, the Nerd Font and the fallbacks stay behind it", async () => {
  onPc = ["Hack Nerd Font"];
  const { fontStack } = await fresh();
  expect(fontStack("fira-code")).toBe(`"Fira Code", "Hack Nerd Font", ${BASE}`);
  expect(fontStack("jetbrains-mono")).toBe(`"JetBrains Mono", "Hack Nerd Font", ${BASE}`);
  // Windows may have its own "Cascadia Code": ours must not take its name.
  expect(fontStack("cascadia-code").startsWith('"Cascadia Code Bundled", ')).toBe(true);
});

test("Consolas is offered only where installed", async () => {
  expect((await fresh()).availableFonts().map(f => f.id)).not.toContain("consolas");
  onPc = ["Consolas"];
  expect((await fresh()).availableFonts().map(f => f.id)).toContain("consolas");
});

test("code follows the choice; automatic leaves the stylesheet's font", async () => {
  const { setAppearance, fontStack } = await fresh();
  const code = () => document.documentElement.style.getPropertyValue("--font-mono");
  expect(code()).toBe("");
  setAppearance({ font: "geist-mono" });
  expect(code()).toBe(fontStack("geist-mono"));
  setAppearance({ font: null });
  expect(code()).toBe("");
});

test("a terminal gets the font only once both weights are loaded", async () => {
  const { setAppearance, showFont, fontStack } = await fresh();
  setAppearance({ font: "victor-mono" });
  hold = true;
  const term = { options: {} as { fontFamily?: string } }, after = vi.fn();
  const shown = showFont(term, after);
  expect(loads).toEqual(expect.arrayContaining(['400 14px "Victor Mono"', '700 14px "Victor Mono"', '400 14px "JetBrains Mono"', '700 14px "JetBrains Mono"']));
  expect(term.options.fontFamily).toBeUndefined();
  finish.forEach(done => done());
  await shown;
  expect(term.options.fontFamily).toBe(fontStack("victor-mono"));
  expect(after).toHaveBeenCalledTimes(1);
});

test("a font chosen while another was loading wins", async () => {
  const { setAppearance, showFont } = await fresh();
  setAppearance({ font: "fira-code" });
  hold = true;
  const term = { options: {} as { fontFamily?: string } };
  const first = showFont(term);
  setAppearance({ font: "roboto-mono" });
  finish.forEach(done => done());
  await first;
  expect(term.options.fontFamily).toBeUndefined();
});

test("every bundled font has both weights with latin and latin-ext, from files that exist", async () => {
  const { FONTS } = await fresh();
  const faces = readFileSync("src/styles/fonts.css", "utf8").split("@font-face").slice(1);
  for (const { id, family } of FONTS.filter(f => !["jetbrains-mono", "consolas"].includes(f.id))) {
    for (const weight of ["400", "700"]) {
      for (const subset of ["latin", "latin-ext"]) {
        const file = `@fontsource/${id}/files/${id}-${subset}-${weight}-normal.woff2`;
        expect(faces.filter(f => f.includes(`"${family}"`) && f.includes(`font-weight: ${weight};`) && f.includes(file)), file).toHaveLength(1);
        expect(readFileSync(`node_modules/${file}`).length).toBeGreaterThan(0);
      }
    }
  }
});
