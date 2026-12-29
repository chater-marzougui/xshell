import { expect, test } from "vitest";
import { cantJoin, choices, firstChoice, memberState } from "./team";
import type { Tab } from "../types";

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, projectPath: "C:\\p\\shop", agent: "claude", ...over });
const session = (id: string, over: any = {}) => ({ id, title: id, agent: "claude", timestamp: "2026-12-01T10:00:00Z", project_path: "C:\\p\\shop", ...over }) as any;

test("folders with secrets or personal data can't join", () => {
  expect(cantJoin("C:\\w\\acme-secrets")).toBe("Secrets, can't be added");
  expect(cantJoin("C:\\w\\Secrets\\")).toBeTruthy();
  expect(cantJoin("/w/data")).toBe("Data, can't be added");
  for (const ok of ["C:\\w\\acme-mind", "C:\\data\\shop", "/w/database", "/w/secretary"]) expect(cantJoin(ok)).toBeNull();
});
test("a project offers its open chats, past chats and new ones", () => {
  const tabs = [tab("a", { sessionId: "s1", lastActiveAt: 1 }), tab("b", { projectPath: "c:\\P\\Shop", lastActiveAt: 5 }), tab("sh", { shellMode: "raw" }), tab("other", { projectPath: "C:\\p\\x" })];
  const list = choices("C:\\p\\shop", tabs, [session("s1"), session("old", { timestamp: "2026-11-01T10:00:00Z" }), session("newer")], ["claude", "codex"]);
  expect(list.open.map(o => o.value)).toEqual(["open:b", "open:a"]);
  expect(list.past.map(o => o.value)).toEqual(["past:newer", "past:old"]);
  expect(list.fresh).toEqual([{ value: "new:claude", label: "New chat with Claude Code" }, { value: "new:codex", label: "New chat with Codex" }]);
  expect(firstChoice(list, "ask")).toBe("open:b");
  expect(firstChoice({ ...list, open: [] }, "codex")).toBe("new:codex");
  expect(firstChoice({ ...list, open: [] }, "ask")).toBe("new:claude");
});
test("what a member is doing, in words", () => {
  expect(memberState(tab("a"), undefined, false)).toBe("starting");
  expect(memberState(tab("a"), undefined, true)).toBe("ready");
  expect(memberState(tab("a"), "done", true)).toBe("done");
  expect(memberState(tab("a", { agent: "cursor" }), undefined, false)).toBe("ready"); // reports nothing
  expect(memberState(tab("a"), "working", true)).toBe("working");
});
