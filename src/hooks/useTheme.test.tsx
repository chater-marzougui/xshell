// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));
import { setAppearance } from "../lib/appearance";
import { setPreview, useApplyTheme } from "./useTheme";
import { THEMES } from "../lib/themes";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const windows = { matches: false, listeners: new Set<() => void>() };
window.matchMedia = () => ({ get matches() { return windows.matches; }, addEventListener: (_: string, fn: () => void) => windows.listeners.add(fn), removeEventListener: (_: string, fn: () => void) => windows.listeners.delete(fn) }) as unknown as MediaQueryList;

test("the theme is put on <html>, and follows Windows while asked to", async () => {
  let kind = "";
  function Probe() { kind = useApplyTheme(); return null; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe />));
  const html = document.documentElement;
  const shown = () => [kind, html.dataset.theme, html.style.getPropertyValue("--bg-surface")];
  expect(shown()).toEqual(["dark", "dark", "#1c1c1b"]);

  act(() => setAppearance({ themeId: "latte" }));
  expect(shown()).toEqual(["light", "light", "#eff1f5"]);
  act(() => setAppearance({ accent: "#00ff00" }));
  expect(html.style.getPropertyValue("--accent-terracotta")).toBe("#00ff00");

  act(() => setAppearance({ followSystem: true }));
  expect(shown()).toEqual(["light", "light", "#faf9f5"]);
  act(() => { windows.matches = true; windows.listeners.forEach(fn => fn()); });
  expect(shown()).toEqual(["dark", "dark", "#1c1c1b"]);

  // A theme being made is shown instead, with its own accent.
  act(() => setPreview(THEMES.find(t => t.id === "nord")!));
  expect(shown()).toEqual(["dark", "dark", "#2e3440"]);
  expect(html.style.getPropertyValue("--accent-terracotta")).toBe("#88c0d0");
  act(() => setPreview(null));
  expect(shown()).toEqual(["dark", "dark", "#1c1c1b"]);
  act(() => root.unmount());
});
