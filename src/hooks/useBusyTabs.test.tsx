// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../types";
import type { TabStatus } from "../lib/tabStatus";
import { useBusyTabs } from "./useBusyTabs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

const tabs: Tab[] = [{ id: "a", type: "terminal", title: "a", agent: "cursor" }, { id: "c", type: "terminal", title: "c" }];

function mount() {
  let renders = 0;
  let out!: ReturnType<typeof useBusyTabs>;
  const Probe = ({ status }: { status: Record<string, TabStatus> }) => { renders++; out = useBusyTabs(tabs, status); return null; };
  const root = createRoot(document.createElement("div"));
  const render = (status: Record<string, TabStatus> = {}) => act(() => root.render(<Probe status={status} />));
  render();
  return {
    render,
    busy: () => out.busy.map(t => t.id),
    print: () => act(() => out.reportOutput("a")),
    renders: () => renders,
  };
}
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

test("a tab that printed is busy, and stops a minute after its last output without any other event", () => {
  const app = mount();
  expect(app.busy()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  app.print();
  expect(app.busy()).toEqual(["a"]);
  wait(30_000);
  app.print();
  wait(59_999);
  expect(app.busy()).toEqual(["a"]);
  wait(1);
  expect(app.busy()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

test("more output from a busy tab does not render the app again", () => {
  const app = mount();
  app.print();
  const before = app.renders();
  wait(5_000);
  app.print();
  wait(5_000);
  app.print();
  expect(app.renders()).toBe(before);
});

test("status changes show at once", () => {
  const app = mount();
  app.render({ c: "working" });
  expect(app.busy()).toEqual(["c"]);
  expect(vi.getTimerCount()).toBe(0);
  app.render({ c: "done" });
  expect(app.busy()).toEqual([]);
});

test("output from a tab that waits for the user does not render the app", () => {
  const app = mount();
  app.render({ a: "waiting" });
  const before = app.renders();
  app.print();
  wait(5_000);
  app.print();
  expect(app.renders()).toBe(before);
  expect(app.busy()).toEqual([]);
});
