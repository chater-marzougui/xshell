// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useKeepAwake } from "./useKeepAwake";

const invoke = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => { vi.useFakeTimers(); invoke.mockClear(); });
afterEach(() => vi.useRealTimers());

function mount(busy: boolean, enabled = true, strict = false) {
  const Probe = (p: { busy: boolean; enabled: boolean }) => { useKeepAwake(p.busy, p.enabled); return null; };
  const root = createRoot(document.createElement("div"));
  const render = (busy: boolean, enabled = true) => act(() => root.render(strict ? <StrictMode><Probe busy={busy} enabled={enabled} /></StrictMode> : <Probe busy={busy} enabled={enabled} />));
  render(busy, enabled);
  return render;
}
const sent = () => invoke.mock.calls.map((c: any[]) => { expect(c[0]).toBe("keep_awake"); return c[1].on; });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

test("asks at once, and drops the request 60 s after the work ends", () => {
  const render = mount(false);
  expect(sent()).toEqual([false]);
  render(true);
  expect(sent()).toEqual([false, true]);
  render(false);
  wait(59_999);
  expect(sent()).toEqual([false, true]);
  wait(1);
  expect(sent()).toEqual([false, true, false]);
});

test("work that starts again within a minute keeps the request without a gap", () => {
  const render = mount(true);
  render(false);
  wait(30_000);
  render(true);
  wait(120_000);
  expect(sent()).toEqual([false, true]);
});

test("turning the setting off drops the request at once", () => {
  const render = mount(true);
  render(true, false);
  expect(sent()).toEqual([false, true, false]);
  wait(120_000);
  expect(sent()).toHaveLength(3);
});

test("turning the setting off during the last minute drops it at once too", () => {
  const render = mount(true);
  render(false);
  render(false, false);
  expect(sent()).toEqual([false, true, false]);
});

test("while the setting is off nothing is asked for", () => {
  const render = mount(true, false);
  render(false, false);
  wait(120_000);
  expect(sent()).toEqual([false]);
});

test("in development, where React runs effects twice, the request still ends up on", () => {
  mount(true, true, true);
  expect(sent()[sent().length - 1]).toBe(true);
});
