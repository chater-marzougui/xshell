import { expect, test } from "vitest";
import { recentEntries } from "./recentTabs";

const tab = (id: string) => ({ kind: "tab" as const, id });
const group = (id: string, ...panes: string[]) => ({
  kind: "group" as const, id,
  group: { id, name: id, layout: { kind: "split" as const, direction: "row" as const, ratio: 0.5, children: [{ kind: "leaf" as const, tabId: panes[0] }, { kind: "leaf" as const, tabId: panes[1] }] as [any, any] } },
});
const at = (times: Record<string, number>) => (id: string) => times[id] ?? 0;

test("newest first, the active one always first", () => {
  const entries = [tab("a"), tab("b"), tab("c")];
  expect(recentEntries(entries, at({ a: 1, b: 3, c: 2 }), "home")).toEqual(["b", "c", "a"]);
  expect(recentEntries(entries, at({ a: 1, b: 3, c: 2 }), "a")).toEqual(["a", "b", "c"]);
});

test("a group takes its newest pane", () => {
  const entries = [tab("a"), group("g", "p", "q"), tab("b")];
  expect(recentEntries(entries, at({ a: 2, p: 1, q: 4, b: 3 }), "home")).toEqual(["g", "b", "a"]);
});
