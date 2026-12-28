// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const calls = vi.hoisted(() => ({ invoke: vi.fn(), open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke, Channel: class {} }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: calls.open, save: calls.save }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));
import { ThemeSettings } from "./ThemeSettings";
import { DEFAULTS, getAppearance, setAppearance } from "../../lib/appearance";
import { useApplyTheme } from "../../hooks/useTheme";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
function App() { useApplyTheme(); return <ThemeSettings />; }
beforeEach(async () => {
  calls.invoke.mockReset().mockResolvedValue(undefined); calls.open.mockReset(); calls.save.mockReset();
  setAppearance(DEFAULTS);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<App />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const css = (name: string) => document.documentElement.style.getPropertyValue(name);
const button = (name: string) => [...host.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") ?? b.textContent!.trim()) === name)!;
const press = (name: string) => act(async () => { button(name).click(); });
const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const radio = (group: string, name: string) => [...host.querySelectorAll(`[role="radiogroup"][aria-label="${group}"] label`)].find(l => l.querySelector(".theme-card-name")!.textContent === name)!.querySelector("input")!;
const groups = () => [...host.querySelectorAll('[role="radiogroup"]')].map(g => g.getAttribute("aria-label"));
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("a theme is picked from its card", () => {
  expect(radio("Theme", "Dark").checked).toBe(true);
  act(() => radio("Theme", "Nord").click());
  expect(getAppearance().themeId).toBe("nord");
  expect(radio("Theme", "Nord").checked).toBe(true);
  expect(css("--bg-surface")).toBe("#2e3440");
});

test("following Windows asks for a light and a dark theme", () => {
  act(() => radio("Theme", "Nord").click());
  expect(host.textContent).toContain("Switches with the light or dark mode of your PC");
  act(() => field("Follow Windows").click());
  expect(getAppearance()).toMatchObject({ followSystem: true, darkThemeId: "nord", lightThemeId: "light" });
  expect(groups()).toEqual(["For light mode", "For dark mode"]);
  act(() => radio("For light mode", "Light Owl").click());
  expect(getAppearance().lightThemeId).toBe("light-owl");
  // happy-dom says Windows is light.
  expect(css("--bg-surface")).toBe("#fbfbfb");
  act(() => field("Follow Windows").click());
  expect(getAppearance()).toMatchObject({ followSystem: false, themeId: "light-owl" });
});

test("the accent color, and back to the theme's own", () => {
  act(() => { host.querySelector<HTMLButtonElement>(".theme-accent .color-swatch[style]")!.click(); });
  expect(getAppearance().accent).toBe("#1ABC9C");
  expect(css("--accent-terracotta")).toBe("#1abc9c");
  act(() => { host.querySelector<HTMLButtonElement>(".theme-accent .color-swatch-default")!.click(); });
  expect(getAppearance().accent).toBeNull();
});

test("an own theme shows while it is made, and Cancel or Escape goes back", async () => {
  await press("Make your own");
  expect(field("Name").value).toBe("Dark copy");
  type(field("Background hex"), "#102030");
  expect(css("--bg-surface")).toBe("#102030");
  expect(field("Background").value).toBe("#102030");
  type(field("Background hex"), "#10");
  expect(css("--bg-surface")).toBe("#102030");
  await press("Cancel");
  expect(css("--bg-surface")).toBe("#1c1c1b");
  expect(getAppearance().customThemes).toEqual([]);

  await press("Make your own");
  type(field("Accent"), "#00ff00");
  expect(css("--accent-terracotta")).toBe("#00ff00");
  act(() => { field("Name").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(field("Name")).toBeNull();
  expect(css("--accent-terracotta")).toBe("#c96442");
});

test("a saved theme is on, and can be edited and deleted", async () => {
  act(() => setAppearance({ accent: "#123456" }));
  await press("Make your own");
  expect(field("Accent hex").value).toBe("#123456");
  type(field("Name"), "Mine");
  await press("Save");
  const [mine] = getAppearance().customThemes;
  expect(mine).toMatchObject({ name: "Mine", kind: "dark", accent: "#123456" });
  expect(getAppearance()).toMatchObject({ themeId: mine.id, accent: null });
  expect(radio("Theme", "Mine").checked).toBe(true);

  await press("Edit Mine");
  act(() => { const kind = host.querySelector("select")!; kind.value = "light"; kind.dispatchEvent(new Event("change", { bubbles: true })); });
  await press("Save");
  expect(getAppearance().customThemes).toEqual([expect.objectContaining({ id: mine.id, kind: "light" })]);
  // Colors that belonged to the dark original don't stay on a light theme.
  expect(getAppearance().customThemes[0].code).toBeUndefined();

  await press("Delete Mine");
  expect(host.querySelector('[role="alertdialog"]')!.textContent).toContain('Delete "Mine"?');
  await press("Delete");
  expect(getAppearance().customThemes).toEqual([]);
  expect(getAppearance().themeId).toBe("light");
});

test("text that would be hard to read is warned about", async () => {
  await press("Make your own");
  expect(host.textContent).not.toContain("hard to read");
  type(field("Text hex"), "#333333");
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("Text would be hard to read on this background.");
});

test("export writes the theme where the user says, import reads one back", async () => {
  await press("Make your own");
  type(field("Name"), "Mine");
  await press("Save");
  calls.save.mockResolvedValue("C:\\t\\Mine.json");
  await press("Export Mine");
  expect(calls.save).toHaveBeenCalledWith({ defaultPath: "Mine.json", filters: [{ name: "Theme", extensions: ["json"] }] });
  const [command, args] = calls.invoke.mock.lastCall!;
  expect(command).toBe("save_theme_file");
  expect(args.path).toBe("C:\\t\\Mine.json");
  expect(JSON.parse(args.content)).toMatchObject({ name: "Mine", kind: "dark" });
  expect(JSON.parse(args.content).id).toBeUndefined();

  calls.open.mockResolvedValue("C:\\t\\other.json");
  calls.invoke.mockResolvedValue(args.content.replace('"Mine"', '"Other"'));
  await press("Import…");
  expect(calls.invoke).toHaveBeenLastCalledWith("read_text_file", { path: "C:\\t\\other.json" });
  expect(getAppearance().customThemes.map(t => t.name)).toEqual(["Mine", "Other"]);
  expect(radio("Theme", "Other").checked).toBe(true);
});

test.each([["{", "This is not a theme file."], ["{}", "The theme has no name."], [" ".repeat(70000), "That file is too big for a theme."]])("a bad file is refused (%#)", async (text, reason) => {
  calls.open.mockResolvedValue("C:\\t\\bad.json");
  calls.invoke.mockResolvedValue(text);
  await press("Import…");
  expect(host.querySelector('[role="alert"]')!.textContent).toBe(reason);
  expect(getAppearance().customThemes).toEqual([]);
});
