import { expect, test } from "vitest";
import { followSession, nameTab, tabLabels, tabName, tabSlot } from "./tabNames";
import type { SessionInfo, Tab } from "../types";

const tab = (over: Partial<Tab> = {}): Tab => ({ id: "t", type: "terminal", title: "Fix login bug", sessionId: "s", ...over });
const session = (title: string, renamed = false) => ({ id: "s", title, renamed }) as SessionInfo;

test("a chat shows its title over the project, a shell the other way round", () => {
  expect(tabLabels(tab(), "shop")).toEqual({ title: "Fix login bug", subtitle: "shop" });
  expect(tabLabels(tab({ shellMode: "raw", title: "PowerShell" }), "shop")).toEqual({ title: "shop", subtitle: "PowerShell" });
  expect(tabLabels(tab({ shellMode: "raw", title: "PowerShell" }), "")).toEqual({ title: "PowerShell", subtitle: "PowerShell" });
});
test("a given name comes first, for shells too", () => {
  expect(tabLabels(tab({ customTitle: "Login" }), "shop")).toEqual({ title: "Login", subtitle: "shop" });
  expect(tabLabels(tab({ shellMode: "raw", title: "PowerShell", customTitle: "Server" }), "shop")).toEqual({ title: "Server", subtitle: "shop" });
  expect(tabLabels(tab({ shellMode: "raw", title: "PowerShell", customTitle: "Server" }), "")).toEqual({ title: "Server", subtitle: "PowerShell" });
});
test("an SSH tab goes by its host", () => {
  const ssh = tab({ shellMode: "raw", title: "PowerShell", sshHost: "web" });
  expect(tabLabels(ssh, "shop")).toEqual({ title: "web", subtitle: "SSH" });
  expect(tabLabels({ ...ssh, customTitle: "Production" }, "shop")).toEqual({ title: "Production", subtitle: "SSH" });
  expect(tabName(ssh)).toBe("web");
});
test("naming a tab, and going back to the automatic title", () => {
  const named = nameTab(tab(), "  Login ");
  expect(named.customTitle).toBe("Login");
  expect(named.title).toBe("Fix login bug");
  expect(nameTab(named, " ").customTitle).toBeUndefined();
  expect(nameTab(tab(), "Fix login bug", "Fix login bug").customTitle).toBeUndefined();
});
test("a new automatic title keeps the given name", () => {
  expect(followSession(tab({ customTitle: "Login" }), session("Better title"))).toMatchObject({ title: "Better title", customTitle: "Login" });
});
test("a later /rename in the chat replaces it", () => {
  const t = followSession(tab({ customTitle: "Login" }), session("From chat", true));
  expect(t).toMatchObject({ title: "From chat", renamed: true });
  expect(t.customTitle).toBeUndefined();
});
test("nothing new, same tab", () => {
  const t = tab({ customTitle: "Login" });
  expect(followSession(t, session("Fix login bug", true))).toBe(t);
});

const key = (code: string, over = {}) => ({ code, altKey: true, ctrlKey: false, shiftKey: false, metaKey: false, ...over });
test("Alt and a digit key pick a tab, whatever the layout types there", () => {
  expect(tabSlot(key("Digit1"), false)).toBe(0);
  expect(tabSlot(key("Digit9"), false)).toBe(8);
});
test("other keys are left alone", () => {
  for (const k of [key("Digit0"), key("Numpad1"), key("KeyA"), key("Digit1", { altKey: false }), key("Digit1", { ctrlKey: true }), key("Digit1", { shiftKey: true }), key("Digit1", { metaKey: true })])
    expect(tabSlot(k, false)).toBeNull();
});
test("Command on a Mac, where Alt and a digit type a character", () => {
  expect(tabSlot(key("Digit2", { altKey: false, metaKey: true }), true)).toBe(1);
  expect(tabSlot(key("Digit2"), true)).toBeNull();
});
test("a run tab is called after its command, over the project", () => {
  const run = tab({ shellMode: "raw", title: "Dev server", runCommand: "npm run dev" });
  expect(tabLabels(run, "shop")).toEqual({ title: "Dev server", subtitle: "shop" });
  expect(tabLabels({ ...run, customTitle: "Web" }, "shop")).toEqual({ title: "Web", subtitle: "shop" });
});
