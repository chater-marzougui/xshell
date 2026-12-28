import { expect, test } from "vitest";
import { isRestorable, pinnedFirst, restored } from "./pins";
import type { Tab } from "../types";

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, ...over });
const entry = (id: string, over: Partial<Tab> = {}) => ({ kind: "tab" as const, id, tab: tab(id, over) });

test("pinned tabs come first and keep their order", () => {
  const group = { kind: "group" as const, id: "g" };
  const all = [entry("a"), entry("b", { pinned: true }), group, entry("c", { pinned: true }), entry("d")];
  expect(pinnedFirst(all).map(e => e.id)).toEqual(["b", "c", "a", "g", "d"]);
});
test("chats come back after a restart, shells only when pinned", () => {
  expect(isRestorable(tab("a", { sessionId: "s", projectPath: "/p" }))).toBe(true);
  expect(isRestorable(tab("a", { projectPath: "/p", shellMode: "raw" }))).toBe(false);
  expect(isRestorable(tab("a", { projectPath: "", shellMode: "raw", pinned: true }))).toBe(true);
  expect(isRestorable(tab("a", { projectPath: "/p", pinned: true }))).toBe(false); // a chat nobody wrote in
});
test("a restored run tab keeps its command but does not run it by itself", () => {
  const back = restored(tab("a", { shellMode: "raw", pinned: true, runCommand: "npm run dev", runOnStart: true }));
  expect(back.runCommand).toBe("npm run dev");
  expect(back.runOnStart).toBeUndefined();
  expect(back.pinned).toBe(true);
});
