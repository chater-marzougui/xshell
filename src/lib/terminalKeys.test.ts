import { afterEach, describe, expect, test } from "vitest";
import { setShortcuts } from "./shortcuts";
import { keyAction } from "./terminalKeys";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({ type: "keydown", key: k, code: "", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
const agent = { isAgent: true, hasSelection: false };
const shell = { isAgent: false, hasSelection: false };

describe("Shift+Enter", () => {
  test("inserts a newline in agent tabs", () => {
    expect(keyAction(key("Enter", { shiftKey: true }), agent)).toEqual({ type: "send", data: "\x1b\r" });
  });
  test("is left to the shell in raw shell tabs", () => {
    expect(keyAction(key("Enter", { shiftKey: true }), shell)).toBeNull();
  });
  test("plain Enter still submits", () => {
    expect(keyAction(key("Enter"), agent)).toBeNull();
  });
});

describe("Ctrl+_", () => {
  test.each([["agent", agent], ["Git Bash", { ...shell, shellId: "gitbash" }], ["zsh", { ...shell, shellId: "zsh" }]])("sends undo in %s tabs instead of zooming", (_n, ctx) => {
    expect(keyAction(key("_", { ctrlKey: true, shiftKey: true }), ctx)).toEqual({ type: "send", data: "\x1f" });
  });
  test.each(["powershell", "pwsh", "cmd"])("still zooms in %s, which would type a stray character", shellId => {
    expect(keyAction(key("_", { ctrlKey: true, shiftKey: true }), { ...shell, shellId })).toEqual({ type: "zoom", delta: -1 });
  });
  test("Ctrl+- still zooms out", () => {
    expect(keyAction(key("-", { ctrlKey: true }), agent)).toEqual({ type: "zoom", delta: -1 });
  });
});

describe("unchanged shortcuts", () => {
  test("Ctrl+C copies only with a selection", () => {
    expect(keyAction(key("c", { ctrlKey: true }), { ...agent, hasSelection: true })).toEqual({ type: "copy" });
    expect(keyAction(key("c", { ctrlKey: true }), agent)).toBeNull();
  });
  test("Ctrl+V pastes", () => {
    expect(keyAction(key("v", { ctrlKey: true }), shell)).toEqual({ type: "paste" });
  });
});
test("F3 finds in the terminal, except in full-screen programs of a shell (htop, mc)", () => {
  const f3 = { type: "keydown", key: "F3", code: "F3", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
  const ctx = { isAgent: false, shellId: "bash", hasSelection: false };
  expect(keyAction(f3, ctx)).toEqual({ type: "find" });
  expect(keyAction(f3, { ...ctx, fullScreen: true })).toBeNull();
  expect(keyAction(f3, { ...ctx, isAgent: true, fullScreen: true })).toEqual({ type: "find" });
  expect(keyAction({ ...f3, ctrlKey: true }, ctx)).toBeNull();
});
test("Alt+F4 closes the window instead of going to the program", () => {
  expect(keyAction(key("F4", { altKey: true }), shell)).toEqual({ type: "leave" });
  expect(keyAction(key("F4"), shell)).toBeNull();
  expect(keyAction(key("F4", { altKey: true, ctrlKey: true }), shell)).toBeNull();
});

describe("a changed find key", () => {
  afterEach(() => setShortcuts({}));
  test("F3 goes to the program and the new keys find", () => {
    setShortcuts({ findInTerminal: "Ctrl+Shift+G" });
    expect(keyAction(key("F3"), shell)).toBeNull();
    expect(keyAction(key("G", { ctrlKey: true, shiftKey: true }), shell)).toEqual({ type: "find" });
    // Only F3 is left to full-screen programs.
    expect(keyAction(key("G", { ctrlKey: true, shiftKey: true }), { ...shell, fullScreen: true })).toEqual({ type: "find" });
  });
  test("switched off, F3 goes to the program", () => {
    setShortcuts({ findInTerminal: null });
    expect(keyAction(key("F3"), agent)).toBeNull();
  });
});
