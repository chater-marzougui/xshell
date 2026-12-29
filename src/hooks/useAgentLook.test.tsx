// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
const io = vi.hoisted(() => ({ waiting: null as string | null, calls: [] as [string, any][] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (c: string, a: any) => { io.calls.push([c, a]); if (c === "take_look_change") { const t = io.waiting; io.waiting = null; return t; } } }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));
import { DEFAULTS, getAppearance, setAppearance } from "../lib/appearance";
import { useAgentLook } from "./useAgentLook";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLElement;
const setIcons = vi.fn(), setTerminal = vi.fn();
const called = (name: string) => io.calls.filter(c => c[0] === name).map(c => c[1]);
function Probe() {
  const { notice } = useAgentLook({ ready: true, projects: [{ path: "C:\\a", name: "a" }], icons: {}, terminal: { background: "#1c1c1b", fontSize: 14, fontWeight: 400 }, setIcons, setTerminal });
  return <>{notice}</>;
}
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(async () => { vi.useFakeTimers(); io.waiting = null; io.calls = []; setIcons.mockReset(); setAppearance({ ...DEFAULTS, agentsCanChange: true }); host = document.createElement("div"); root = createRoot(host); await act(async () => root.render(<Probe />)); });
afterEach(() => { act(() => root.unmount()); setAppearance(DEFAULTS); vi.useRealTimers(); });

test("a change is applied, answered and can be undone", async () => {
  await later(500);
  expect(JSON.parse(called("publish_look")[0].content).projects[0].path).toBe("C:\\a");
  io.waiting = JSON.stringify({ projects: { "C:\\a": { color: "#ff0000" } }, global: { theme: "nord" } });
  await later(1100);
  expect(getAppearance().themeId).toBe("nord");
  expect(setIcons).toHaveBeenLastCalledWith({ "c:\\a": { color: "#ff0000" } });
  expect(JSON.parse(called("answer_look")[0].content)).toMatchObject({ ok: true, problems: [] });
  expect(host.textContent).toContain("An agent changed the look");
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Undo")!.click());
  expect(getAppearance().themeId).toBe("dark");
  expect(setIcons).toHaveBeenLastCalledWith({});
  expect(host.textContent).toBe("");
});

test("text that is not JSON is answered with the reason, and shows nothing", async () => {
  io.waiting = "{ nope";
  await later(1100);
  expect(JSON.parse(called("answer_look")[0].content)).toMatchObject({ ok: false, done: [] });
  expect(host.textContent).toBe("");
});

test("nothing is read or written while it is off", async () => {
  await act(async () => setAppearance({ agentsCanChange: false }));
  io.calls = [];
  io.waiting = "{}";
  await later(5000);
  expect(io.calls).toEqual([]);
});
