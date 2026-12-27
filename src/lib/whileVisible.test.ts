import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { whileVisible } from "./whileVisible";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const setup = () => { const calls: string[] = []; return { calls, v: whileVisible(() => calls.push("on"), () => calls.push("off"), 10_000) }; };

test("turned on when shown, off a while after hiding", () => {
  const { calls, v } = setup();
  v.shown(true);
  v.shown(false);
  vi.advanceTimersByTime(9_999);
  expect(calls).toEqual(["on"]);
  vi.advanceTimersByTime(1);
  expect(calls).toEqual(["on", "off"]);
  v.shown(true);
  expect(calls).toEqual(["on", "off", "on"]);
});
test("switching back and forth keeps it", () => {
  const { calls, v } = setup();
  for (let i = 0; i < 5; i++) { v.shown(true); v.shown(false); vi.advanceTimersByTime(5_000); }
  expect(calls).toEqual(["on"]);
});
test("a disabled one stays off, and enabling waits until it is shown", () => {
  const { calls, v } = setup();
  v.enable(false);
  v.shown(true);
  expect(calls).toEqual([]);
  v.enable(true);
  expect(calls).toEqual(["on"]);
  v.enable(false);
  expect(calls).toEqual(["on", "off"]);
  v.shown(false);
  v.enable(true);
  expect(calls).toEqual(["on", "off"]);
});
test("nothing happens after it is stopped", () => {
  const { calls, v } = setup();
  v.shown(true); v.shown(false); v.stop();
  vi.advanceTimersByTime(60_000);
  expect(calls).toEqual(["on"]);
});
