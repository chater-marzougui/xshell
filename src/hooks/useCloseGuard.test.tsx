// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { closeQuestion, type CloseQuestion } from "../lib/closing";
import { dropTab, setDraft } from "../lib/drafts";
import { useCloseGuard } from "./useCloseGuard";
import { useNoReload } from "./useNoReload";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Closes the way Tauri's onCloseRequested does: waits for the handler, then destroys unless it said no.
const win = vi.hoisted(() => ({
  handler: null as null | ((e: { preventDefault(): void }) => unknown),
  listens: 0,
  destroy: vi.fn(() => Promise.resolve()),
  unminimize: vi.fn(() => Promise.resolve()),
  show: vi.fn(() => Promise.resolve()),
  setFocus: vi.fn(() => Promise.resolve()),
  onCloseRequested(handler: any) { win.listens++; win.handler = handler; return Promise.resolve(() => { win.handler = null; }); },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
const invoke = vi.hoisted(() => vi.fn((_command: string) => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

beforeEach(() => { vi.clearAllMocks(); win.handler = null; win.listens = 0; });

const close = () => act(async () => {
  let prevented = false;
  await win.handler!({ preventDefault: () => { prevented = true; } });
  if (!prevented) await win.destroy();
});

function mount(ask: () => CloseQuestion | null) {
  let out!: ReturnType<typeof useCloseGuard>;
  const Probe = ({ ask }: { ask: () => CloseQuestion | null }) => { out = useCloseGuard(ask); return null; };
  const root = createRoot(document.createElement("div"));
  const render = (next: () => CloseQuestion | null) => act(async () => root.render(<Probe ask={next} />));
  return { render, start: () => render(ask), question: () => out.question, confirm: () => act(async () => out.confirm()), cancel: () => act(async () => out.cancel()), unmount: () => act(async () => root.unmount()) };
}
const busyWith = (busy: string[], on = true) => () => closeQuestion({ busy: on ? busy : [], unsaved: [] });

test("every close is answered to Rust before anything else", async () => {
  const ask = vi.fn(busyWith(["a"]));
  const app = mount(ask);
  await app.start();
  await close();
  expect(invoke).toHaveBeenCalledWith("close_answered");
  expect(invoke.mock.invocationCallOrder[0]).toBeLessThan(ask.mock.invocationCallOrder[0]);
  expect(invoke.mock.invocationCallOrder[0]).toBeLessThan(win.unminimize.mock.invocationCallOrder[0]);
  await close();
  expect(invoke).toHaveBeenCalledTimes(2);
});

test("an answer that fails, or never returns, changes nothing", async () => {
  for (const answer of [() => Promise.reject(new Error("no command")), () => new Promise<void>(() => {})]) {
    vi.clearAllMocks();
    invoke.mockImplementationOnce(answer);
    const busy = mount(busyWith(["a"]));
    await busy.start();
    await close();
    expect(busy.question()?.title).toBe("1 agent is still working");
    expect(win.destroy).not.toHaveBeenCalled();
    invoke.mockImplementationOnce(answer);
    const idle = mount(busyWith([]));
    await idle.start();
    await close();
    expect(win.destroy).toHaveBeenCalledTimes(1);
  }
});

test("with a busy agent the window stays open and the question shows, in front", async () => {
  const app = mount(busyWith(["a"]));
  await app.start();
  await close();
  expect(win.destroy).not.toHaveBeenCalled();
  expect(app.question()?.title).toBe("1 agent is still working");
  expect(win.unminimize).toHaveBeenCalled();
  expect(win.show).toHaveBeenCalled();
  expect(win.setFocus).toHaveBeenCalled();
});

test("idle, or switched off, the window closes at once", async () => {
  for (const ask of [busyWith([]), busyWith(["a"], false)]) {
    vi.clearAllMocks();
    const app = mount(ask);
    await app.start();
    await close();
    expect(win.destroy).toHaveBeenCalledTimes(1);
    expect(app.question()).toBeNull();
    expect(win.setFocus).not.toHaveBeenCalled();
  }
});

test("Close anyway destroys the window", async () => {
  const app = mount(busyWith(["a"]));
  await app.start();
  await close();
  await app.confirm();
  expect(win.destroy).toHaveBeenCalledTimes(1);
});

test("Keep open keeps it, and the next close asks again", async () => {
  const app = mount(busyWith(["a"]));
  await app.start();
  await close();
  await app.cancel();
  expect(app.question()).toBeNull();
  expect(win.destroy).not.toHaveBeenCalled();
  await close();
  expect(app.question()).not.toBeNull();
});

test("a second close while the question is open does nothing more", async () => {
  const app = mount(busyWith(["a"]));
  await app.start();
  await close();
  const first = app.question();
  await app.render(busyWith([]));
  await close();
  expect(app.question()).toBe(first);
  expect(win.destroy).not.toHaveBeenCalled();
});

test("if building the question throws, the window closes", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const app = mount(() => { throw new Error("broken"); });
  await app.start();
  await close();
  expect(win.destroy).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});

test("it listens once and reads the latest list", async () => {
  const app = mount(busyWith([]));
  await app.start();
  await app.render(busyWith(["a", "b"]));
  await close();
  expect(win.listens).toBe(1);
  expect(app.question()?.title).toBe("2 agents are still working");
  await app.unmount();
  expect(win.handler).toBeNull();
});

test("Close anyway is not asked about again by the page; a window that stays is guarded again", async () => {
  const app = mount(busyWith(["a"]));
  const Guard = () => { useNoReload(); return null; };
  const guard = createRoot(document.createElement("div"));
  act(() => guard.render(<Guard />));
  setDraft("t", "a", { text: "x", base: "1", original: "" });
  const unload = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  await app.start();
  await close();
  let asked: boolean | null = null;
  win.destroy.mockImplementationOnce(async () => { asked = unload(); throw new Error("stays"); });
  await app.confirm();
  expect(asked).toBe(false);
  expect(unload()).toBe(true);
  dropTab("t");
  act(() => guard.unmount());
});
