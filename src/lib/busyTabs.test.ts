import { expect, test, vi } from "vitest";
import type { Tab } from "../types";
import { busyTabs, outputExpiry, outputReporter } from "./busyTabs";

const tab = (id: string, extra: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, ...extra });
const ids = (tabs: Tab[]) => tabs.map(t => t.id);
const NOW = 1_000_000;

test("an agent that reports working is busy; waiting, done and shells are not", () => {
  const tabs = [tab("claude"), tab("waits"), tab("finished"), tab("shell", { shellMode: "raw" }), tab("codex", { agent: "codex" })];
  const status = { claude: "working", waits: "waiting", finished: "done", shell: "working" } as const;
  expect(ids(busyTabs(tabs, status, { codex: NOW, shell: NOW }, NOW))).toEqual(["claude"]);
});

test.each(["cursor", "antigravity"] as const)("a %s tab is busy while it printed in the last minute", agent => {
  const tabs = [tab("a", { agent })];
  expect(ids(busyTabs(tabs, {}, { a: NOW - 59_000 }, NOW))).toEqual(["a"]);
  expect(busyTabs(tabs, {}, { a: NOW - 61_000 }, NOW)).toEqual([]);
  expect(busyTabs(tabs, {}, {}, NOW)).toEqual([]);
  expect(busyTabs(tabs, { a: "waiting" }, { a: NOW }, NOW)).toEqual([]);
});

test("the next moment output stops counting is that of the tab that fell silent first", () => {
  const busy = [tab("claude"), tab("a", { agent: "cursor" }), tab("b", { agent: "antigravity" })];
  expect(outputExpiry(busy, { claude: 1, a: NOW, b: NOW - 5_000 })).toBe(NOW + 55_000);
  expect(outputExpiry([tab("claude")], { claude: NOW })).toBeNull();
});

test("Cursor and Antigravity output is reported at most once every 5 seconds", () => {
  const report = vi.fn();
  const output = outputReporter();
  const a = tab("a", { agent: "cursor" });
  output(a, report, NOW);
  output(a, report, NOW + 4_999);
  expect(report).toHaveBeenCalledTimes(1);
  output(a, report, NOW + 5_000);
  expect(report).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenLastCalledWith("a");
});

test("other tabs' output is not reported", () => {
  const report = vi.fn();
  for (const other of [tab("c"), tab("x", { agent: "codex" }), tab("o", { agent: "opencode" }), tab("s", { shellMode: "raw", agent: "cursor" })]) outputReporter()(other, report, NOW);
  expect(report).not.toHaveBeenCalled();
});
