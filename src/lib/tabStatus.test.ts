import { describe, expect, test } from "vitest";
import type { Tab } from "../types";
import { alertText, followLiveSessions, groupStatus, newAlerts, nextStatus, updateStatuses, type LiveAgent } from "./tabStatus";

const tab = (over: Partial<Tab> = {}): Tab => ({ id: "t1", type: "terminal", title: "Old", sessionId: "s1", projectPath: "C:\\p", projectName: "p", agent: "claude", ...over });
const live = (over: Partial<LiveAgent> = {}): Record<string, LiveAgent> => ({ t1: { session_id: "s2", status: "idle", project_path: null, name: "New", ...over } });

describe("following the live session", () => {
  test("after /clear or /resume the tab points at the new session", () => {
    expect(followLiveSessions([tab()], live())[0]).toMatchObject({ sessionId: "s2", title: "New" });
  });
  test("after /cd the tab moves to the new folder", () => {
    expect(followLiveSessions([tab()], live({ session_id: "s1", project_path: "C:\\p\\sub" }))[0]).toMatchObject({ sessionId: "s1", projectPath: "C:\\p\\sub", projectName: "sub" });
  });
  test("nothing changed returns the same array", () => {
    const tabs = [tab()];
    expect(followLiveSessions(tabs, live({ session_id: "s1", project_path: "c:\\P" }))).toBe(tabs);
  });
  test("an opencode tab is linked to its chat once it has one, and stays in its folder", () => {
    const [linked] = followLiveSessions([tab({ agent: "opencode", sessionId: undefined })], live({ name: null, project_path: "C:\\other" }));
    expect(linked).toMatchObject({ sessionId: "s2", projectPath: "C:\\p" });
    const tabs = [tab({ agent: "opencode" })];
    expect(followLiveSessions(tabs, live({ session_id: "" }))).toBe(tabs);
  });
  test("raw shells and other agents are never relinked", () => {
    const tabs = [tab({ shellMode: "raw", agent: undefined }), tab({ id: "t2", agent: "codex" })];
    expect(followLiveSessions(tabs, { ...live(), t2: live().t1 })).toBe(tabs);
  });
});

describe("tab status", () => {
  test("live state wins", () => {
    expect(nextStatus(undefined, "busy", false)).toBe("working");
    expect(nextStatus("working", "waiting", true)).toBe("waiting");
  });
  test("finishing in the background is marked done until seen", () => {
    expect(nextStatus("working", "idle", false)).toBe("done");
    expect(nextStatus("done", "idle", false)).toBe("done");
    expect(nextStatus("done", "idle", true)).toBeUndefined();
    expect(nextStatus("working", "idle", true)).toBeUndefined();
  });
  test("without live state a bell's mark stays until the tab is seen", () => {
    expect(nextStatus("waiting", undefined, false)).toBe("waiting");
    expect(nextStatus("waiting", undefined, true)).toBeUndefined();
  });
  test("a vanished agent does not leave the tab working", () => {
    expect(nextStatus("working", undefined, false)).toBeUndefined();
  });
});

describe("across tabs", () => {
  test("a group shows its most urgent pane", () => {
    expect(groupStatus(["working", "waiting", undefined, "done"])).toBe("waiting");
    expect(groupStatus(["working", "done"])).toBe("done");
    expect(groupStatus([undefined])).toBeUndefined();
  });
  test("statuses follow live state and closed tabs are dropped", () => {
    const l = { a: { ...live().t1, status: "busy" } };
    expect(updateStatuses({ gone: "done", b: "waiting" }, ["a", "b"], l, () => false)).toEqual({ a: "working", b: "waiting" });
  });
  test("no change returns the same object", () => {
    const prev = { b: "waiting" as const };
    expect(updateStatuses(prev, ["b"], {}, () => false)).toBe(prev);
  });
  test("alerts once, when a tab starts waiting or finishes", () => {
    expect(newAlerts({ a: "working", b: "waiting" }, { a: "done", b: "waiting", c: "waiting", d: "working" })).toEqual(["a", "c"]);
  });
});

test("the notification says which tab and what happened", () => {
  expect(alertText(tab({ title: "Login bug", agent: "codex" }), "done")).toEqual({ title: "Login bug", body: "Codex finished in p" });
  expect(alertText(tab({ title: "Login bug" }), "waiting")).toEqual({ title: "Login bug", body: "Claude Code needs you in p" });
  expect(alertText(tab({ title: "PowerShell", shellMode: "raw", agent: undefined, projectName: undefined }), "waiting")).toEqual({ title: "PowerShell", body: "The terminal needs you" });
});

test("a notification uses the name given to the tab", () => {
  expect(alertText({ id: "a", type: "terminal", title: "Long automatic title", customTitle: "Login" }, "done").title).toBe("Login");
});

test("an alert shows what the agent said, short and without markdown", () => {
  const t = tab({ title: "Login bug", agent: "codex" });
  expect(alertText(t, "done", "## Done\n\n**All 14 tests** pass, see [`auth.ts`](src/auth.ts).\n```\nnpm test\n```\n- next: deploy")).toEqual({ title: "Login bug", body: "Done All 14 tests pass, see auth.ts. npm test next: deploy", source: "p" });
  const long = alertText(t, "done", "é😀 ".repeat(200)).body;
  expect([...long].length).toBeLessThanOrEqual(161);
  expect(long.endsWith("…")).toBe(true);
  expect(alertText(t, "done", "keeps snake_case and 2 * 3 * 4").body).toBe("keeps snake_case and 2 * 3 * 4");
  for (const nothing of [null, "", " \n "]) expect(alertText(t, "done", nothing).body).toBe("Codex finished in p");
});
