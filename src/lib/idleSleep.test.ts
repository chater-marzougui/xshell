import { expect, test } from "vitest";
import type { Tab } from "../types";
import { DEFAULT_SLEEP, dueToSleep, isQuiet, sleepSettings, type Now } from "./idleSleep";

const tab = (id: string, more: Partial<Tab> = {}) => ({ id, type: "terminal", title: id, sessionId: `s-${id}`, projectPath: "/p", ...more }) as Tab;
const now = (more: Partial<Now> = {}): Now => ({ visible: [], status: {}, reporting: new Set(["a"]), busy: [], running: () => true, unsent: () => false, unsaved: () => false, ...more });

test("an agent that has said it is idle is quiet, one that finished unseen too", () => {
  expect(isQuiet(tab("a"), now())).toBe(true);
  expect(isQuiet(tab("a"), now({ status: { a: "done" } }))).toBe(true);
});
test.each<[string, Partial<Tab>, Partial<Now>]>([
  ["on the screen", {}, { visible: ["a"] }],
  ["at work", {}, { status: { a: "working" } }],
  ["asking something", {}, { status: { a: "waiting" } }],
  ["with unsent text", {}, { unsent: () => true }],
  ["with an unsaved file", {}, { unsaved: () => true }],
  ["not started", {}, { running: () => false }],
  ["still starting", {}, { reporting: new Set() }],
  ["a shell", { shellMode: "raw" }, {}],
  ["a chat that can't be resumed", { sessionId: undefined }, {}],
  ["the orchestrator of a team", { leads: true }, {}],
  ["an older chat that a team asks", { source: { team: "t", close: true } }, {}],
  ["told to stay awake", { staysAwake: true }, {}],
  ["asleep already", { asleep: true }, {}],
])("not when it is %s", (_, more, at) => expect(isQuiet(tab("a", more), now(at))).toBe(false));

test("Cursor and Antigravity never tell their state: printing is what counts", () => {
  expect(isQuiet(tab("a", { agent: "cursor" }), now({ reporting: new Set() }))).toBe(true);
  expect(isQuiet(tab("a", { agent: "cursor" }), now({ reporting: new Set(), busy: ["a"] }))).toBe(false);
});

const MIN = 60_000;
test("sleeps after the time that was chosen, but for the ones used last", () => {
  const tabs = [tab("a", { lastActiveAt: 1 }), tab("b", { lastActiveAt: 3 }), tab("c", { lastActiveAt: 2, pinned: true }), tab("d", { lastActiveAt: 0 })];
  const since = new Map([["a", 0], ["b", 0], ["c", 0], ["d", 30 * MIN]]);
  const ids = (more: Partial<typeof DEFAULT_SLEEP>, at = 60 * MIN) => dueToSleep(tabs, since, { on: true, minutes: 60, pinned: true, keep: 0, ...more }, at).map(t => t.id);
  expect(ids({})).toEqual(["a", "b", "c"]);
  expect(ids({}, 59 * MIN)).toEqual([]);
  expect(ids({ pinned: false })).toEqual(["a", "b"]);
  expect(ids({ keep: 1 })).toEqual(["a", "c"]);
  expect(ids({ keep: 2 })).toEqual(["a"]);
  expect(ids({ on: false })).toEqual([]);
});

test("settings that were saved wrong become usable ones", () => {
  expect(sleepSettings(undefined)).toEqual(DEFAULT_SLEEP);
  expect(sleepSettings({ on: false, minutes: 0, pinned: false, keep: 3 })).toEqual({ on: false, minutes: 5, pinned: false, keep: 3 });
  expect(sleepSettings({ minutes: "x", keep: -2 })).toEqual({ ...DEFAULT_SLEEP, keep: 0 });
});
