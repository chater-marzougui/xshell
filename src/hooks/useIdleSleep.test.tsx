// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../types";

const why = vi.hoisted(() => vi.fn(async (_command: string, _args: { id: string }): Promise<string[]> => []));
vi.mock("@tauri-apps/api/core", () => ({ invoke: why }));
vi.mock("../lib/prompting", () => ({ isOpen: () => true, hasUnsent: () => false }));
vi.mock("../lib/drafts", () => ({ unsaved: () => [] }));
import { useIdleSleep } from "./useIdleSleep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const MIN = 60_000;
const tab = (id: string) => ({ id, type: "terminal", title: id, sessionId: `s-${id}`, projectPath: "/p" }) as Tab;
let root: Root, props: Parameters<typeof useIdleSleep>[0], hook: ReturnType<typeof useIdleSleep>;
const sleep = vi.fn((id: string) => { props = { ...props, tabs: props.tabs.map(t => t.id === id ? { ...t, asleep: true } : t) }; root.render(<Page />); });
const show = async (more: Partial<typeof props> = {}) => { props = { ...props, ...more }; await act(async () => root.render(<Page />)); };
function Page() { hook = useIdleSleep(props); return <>{hook.question}</>; }
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  sleep.mockClear(); why.mockReset(); why.mockResolvedValue([]);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  props = { settings: { on: true, minutes: 30, pinned: true, keep: 0 }, tabs: [tab("a"), tab("b")], visible: ["b"], status: {}, reporting: new Set(["a", "b"]), busy: [], sleep };
});
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); document.body.innerHTML = ""; });

test("an idle tab that is not on the screen sleeps after the time", async () => {
  await show();
  await pass(29 * MIN);
  expect(sleep).not.toHaveBeenCalled();
  await pass(2 * MIN);
  expect(sleep.mock.calls).toEqual([["a"]]);
});

test("work starts the time again, however short", async () => {
  await show();
  await pass(20 * MIN);
  await show({ status: { a: "working" } });
  await show({ status: {} });
  await pass(29 * MIN);
  expect(sleep).not.toHaveBeenCalled();
  await pass(2 * MIN);
  expect(sleep).toHaveBeenCalledOnce();
});

test("a tab with something running is asked about again only later", async () => {
  why.mockResolvedValue(["It still runs node."]);
  await show();
  await pass(33 * MIN);
  expect(why).toHaveBeenCalledOnce();
  why.mockResolvedValue([]);
  await pass(10 * MIN);
  expect(sleep).toHaveBeenCalledWith("a");
});

test("one that was opened during the check stays awake", async () => {
  let answer = (_: string[]) => {};
  why.mockImplementation(() => new Promise(done => { answer = done; }));
  await show();
  await pass(31 * MIN);
  await show({ visible: ["a"] });
  await act(async () => answer([]));
  expect(sleep).not.toHaveBeenCalled();
});

test("by hand: at once, or after a question when something would be lost", async () => {
  await show();
  await act(async () => hook.sleepNow("a"));
  expect(sleep).toHaveBeenCalledWith("a");
  sleep.mockClear();
  why.mockResolvedValue(["It still runs node."]);
  await act(async () => hook.sleepNow("a"));
  expect(sleep).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("It still runs node.");
  await act(async () => { [...document.querySelectorAll("button")].find(b => b.textContent === "Sleep anyway")!.click(); });
  expect(sleep).toHaveBeenCalledWith("a");
});
