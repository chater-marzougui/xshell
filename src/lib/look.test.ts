import { expect, test, vi } from "vitest";
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));
import { DEFAULTS } from "./appearance";
import { applyLook, describeLook, earliest, undoLook, type Files, type LookState } from "./look";

const state = (more: Partial<LookState> = {}): LookState => ({
  projects: [{ path: "C:\\Work\\shop", name: "shop" }, { path: "C:\\Work\\blog", name: "blog" }],
  icons: { "c:\\work\\shop": { color: "#112233", commands: [{ id: "1", name: "Dev", command: "npm run dev" }] } },
  appearance: DEFAULTS, terminal: { background: "#1c1c1b", fontSize: 14, fontWeight: 400 }, ...more,
});
const files: Files = { picture: async p => { if (p.includes("gone")) throw "No such file"; return `kept:${p}`; }, animation: async p => ({ id: "new", name: "file", file: "new.json", info: { src: p, w: 5, h: 3 } }) };
const run = (change: unknown, from = state()) => applyLook(change, () => from, files);

test("projects are changed by path, however it is written, and keep the rest of their settings", async () => {
  const { next, problems } = await run({ projects: { "c:/work/SHOP/": { name: "Shop", icon: "🛒", color: "#AABBCC", opacity: 30, background: { picture: "C:\\t\\bg.png", strength: 25 } } } });
  expect(problems).toEqual([]);
  expect(next.icons["c:\\work\\shop"]).toEqual({ customName: "Shop", icon: "🛒", color: "#aabbcc", colorStrength: 30, background: { path: "kept:C:\\t\\bg.png", strength: 25 }, commands: state().icons["c:\\work\\shop"].commands });
  expect(next.icons["c:\\work\\blog"]).toBeUndefined();
});

test("* is every project, one's own values win, and null goes back to the default", async () => {
  const { next } = await run({ projects: { "C:\\Work\\blog": { icon: "bl" }, "*": { icon: "C:\\t\\i.svg", color: null, opacity: 20 } } });
  expect(next.icons["c:\\work\\blog"]).toEqual({ icon: "BL", colorStrength: 20 });
  expect(next.icons["c:\\work\\shop"]).toMatchObject({ icon: "img:kept:C:\\t\\i.svg", colorStrength: 20 });
  expect(next.icons["c:\\work\\shop"].color).toBeUndefined();
});

test("wrong values are told and change nothing, right ones beside them count", async () => {
  const { next, problems, done } = await run({ projects: { "C:\\other": { color: "#112233" }, "C:\\Work\\blog": { color: "red", icon: "much too long", opacity: 500, name: "Blog", background: "C:\\gone.png", commands: [] } }, global: { theme: "Nope", fontSize: 99, agentsCanChange: false }, extra: 1 });
  expect(next.icons["c:\\work\\blog"]).toEqual({ customName: "Blog" });
  expect(next.appearance).toEqual(DEFAULTS);
  expect(problems).toHaveLength(10);
  expect(problems.join("\n")).toMatch(/C:\\other.*not a project/);
  expect(problems.join("\n")).toMatch(/gone\.png.*No such file/);
  expect(done).toHaveLength(1);
  for (const nothing of [null, [], "x", {}]) expect((await run(nothing)).problems).toHaveLength(1);
});

test("the global look, with themes and fonts by id or name", async () => {
  const { next, problems } = await run({ global: { theme: "night owl", accent: "#ff0000", font: "Fira Code", animationsOff: ["Pan"], animationSpeed: 1.5, projectLine: false, projectStrength: 60, terminalBackground: "#000000", fontSize: 16, fontWeight: 500 } });
  expect(problems).toEqual([]);
  expect(next.appearance).toMatchObject({ themeId: "night-owl", accent: "#ff0000", font: "fira-code", animationsOff: ["pan"], animationSpeed: 1.5, projectLine: false, projectStrength: 60 });
  expect(next.terminal).toEqual({ background: "#000000", fontSize: 16, fontWeight: 500 });
});

test("a theme chosen while Windows decides ends that, unless both are asked for", async () => {
  const from = state({ appearance: { ...DEFAULTS, followSystem: true } });
  expect((await run({ global: { theme: "nord" } }, from)).next.appearance).toMatchObject({ themeId: "nord", followSystem: false });
  expect((await run({ global: { lightTheme: "latte", darkTheme: "mocha", followWindows: true } })).next.appearance).toMatchObject({ followSystem: true, lightThemeId: "latte", darkThemeId: "mocha" });
  expect((await run({ global: { lightTheme: "nord" } })).problems).toHaveLength(1);
});

const sea = { name: "Sea", kind: "dark", background: "#001122", foreground: "#ddeeff", accent: "#00aaff", red: "#ff5555", green: "#55ff55", yellow: "#ffff55", blue: "#5555ff", magenta: "#ff55ff", cyan: "#55ffff" };
test("a new theme can be used by its name at once; new animations are added", async () => {
  const { next, problems } = await run({ newThemes: [sea, { name: "Bad" }], newAnimations: [{ file: "C:\\t\\a.json", name: "Wave" }], global: { theme: "Sea" } });
  expect(problems).toHaveLength(1);
  expect(next.appearance.customThemes.map(t => t.name)).toEqual(["Sea"]);
  expect(next.appearance.themeId).toBe(next.appearance.customThemes[0].id);
  expect(next.appearance.customAnimations).toEqual([{ id: "new", name: "Wave", file: "new.json", frames: 1 }]);
});

test("undo brings back only what was changed", async () => {
  const before = state();
  const first = await run({ projects: { "*": { color: "#00ff00" } }, newThemes: [sea], global: { theme: "Sea" } }, before);
  const second = await run({ projects: { "*": { color: "#0000ff" } }, global: { font: "fira-code" } }, first.next);
  // Meanwhile the user did something else.
  const now = { ...second.next, icons: { ...second.next.icons, "c:\\work\\shop": { ...second.next.icons["c:\\work\\shop"], commands: [] } }, appearance: { ...second.next.appearance, projectLine: false } };
  const back = undoLook(now, earliest(first.undo, second.undo));
  expect(back.icons).toEqual({ "c:\\work\\shop": { color: "#112233", commands: [] } });
  expect(back.appearance).toEqual({ ...DEFAULTS, projectLine: false });
});

test("the description has every project and what can be chosen", () => {
  const look = describeLook(state());
  expect(look.projects).toEqual([{ path: "C:\\Work\\shop", folder: "shop", name: null, icon: null, color: "#112233", opacity: null, background: null }, { path: "C:\\Work\\blog", folder: "blog", name: null, icon: null, color: null, opacity: null, background: null }]);
  expect(look.global).toMatchObject({ theme: "dark", terminalBackground: null, fontSize: 14 });
  expect(look.available.themes).toContainEqual({ id: "night-owl", name: "Night Owl", kind: "dark" });
  expect(JSON.stringify(look)).not.toContain("npm run dev");
});
