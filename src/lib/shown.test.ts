// @vitest-environment happy-dom
import { beforeEach, afterEach, expect, test, vi } from "vitest";
const events = vi.hoisted(() => ({ minimized: (_: { payload: boolean }) => {} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, fn: any) => { events.minimized = fn; return () => {}; } }));
import { pollWhileShown } from "./shown";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { events.minimized({ payload: false }); vi.useRealTimers(); });

test("runs at each interval, not while the window is minimized, and once when it is back", () => {
  const run = vi.fn();
  const stop = pollWhileShown(run, 1000);
  vi.advanceTimersByTime(2000);
  expect(run).toHaveBeenCalledTimes(2);
  events.minimized({ payload: true });
  vi.advanceTimersByTime(60_000);
  expect(run).toHaveBeenCalledTimes(2);
  events.minimized({ payload: false });
  expect(run).toHaveBeenCalledTimes(3);
  events.minimized({ payload: true });
  events.minimized({ payload: false });
  expect(run).toHaveBeenCalledTimes(3); // nothing was missed
  stop();
  events.minimized({ payload: true });
  vi.advanceTimersByTime(5000);
  events.minimized({ payload: false });
  expect(run).toHaveBeenCalledTimes(3);
});
