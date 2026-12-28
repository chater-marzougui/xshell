import { afterEach, expect, test, vi } from "vitest";
import { chordOf, matches, refusal, setRecording, setShortcuts, shortcutLabel, SHORTCUTS, subscribe, withKeys } from "./shortcuts";

const key = (k: string, mods = {}) => ({ key: k, code: "", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
const ctrl = (k: string, mods = {}) => key(k, { ctrlKey: true, ...mods });
afterEach(() => { setShortcuts({}); setRecording(false); vi.unstubAllGlobals(); });

test("writes a chord the same way whatever Caps Lock does", () => {
  expect(chordOf(ctrl("P", { shiftKey: true }))).toBe("Ctrl+Shift+P");
  expect(chordOf(ctrl("P"))).toBe("Ctrl+P");
  expect(chordOf(ctrl("p"))).toBe("Ctrl+P");
  expect(chordOf(key("x", { ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }))).toBe("Ctrl+Alt+Shift+Cmd+X");
  expect(chordOf(key("F3"))).toBe("F3");
  expect(chordOf(ctrl(" "))).toBe("Ctrl+Space");
});
test.each(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"])("a lone %s is no chord", name => {
  expect(chordOf(key(name, { shiftKey: true }))).toBeNull();
});
test("AZERTY: Ctrl with the _ key is not Ctrl+8", () => {
  setShortcuts({ findInFile: "Ctrl+8" });
  const underscore = ctrl("_", { code: "Digit8" });
  expect(chordOf(underscore)).toBe("Ctrl+_");
  expect(matches("findInFile", underscore)).toBe(false);
});
test("AZERTY: Alt and a digit key is the tab shortcut, whatever it types", () => {
  expect(chordOf(key("&", { code: "Digit1", altKey: true }))).toBe("Alt+1");
});

test("every default matches its own keys", () => {
  expect(Object.fromEntries(SHORTCUTS.map(s => [s.id, shortcutLabel(s.id)]))).toEqual({
    quickActions: "Ctrl+K", recentTab: "Ctrl+Tab", findFiles: "Ctrl+Shift+P", findFilesOutside: "Ctrl+P", searchText: "Ctrl+Shift+F",
    sketch: "Ctrl+Shift+D", findInTerminal: "F3", addToPrompt: "Ctrl+L", findInFile: "Ctrl+F", toggleRendered: "Ctrl+Shift+V",
    editFile: "Ctrl+E", saveFile: "Ctrl+S",
  });
  expect(matches("quickActions", ctrl("k"))).toBe(true);
});
test("a Mac uses Cmd in the defaults", () => {
  vi.stubGlobal("navigator", { userAgent: "Macintosh; Intel Mac OS X" });
  expect(shortcutLabel("quickActions")).toBe("Cmd+K");
  expect(shortcutLabel("findFiles")).toBe("Shift+Cmd+P");
  expect(shortcutLabel("findInTerminal")).toBe("F3");
  expect(matches("findFiles", key("p", { metaKey: true, shiftKey: true }))).toBe(true);
  expect(matches("quickActions", ctrl("k"))).toBe(false);
});
test("a changed shortcut matches the new keys and no longer the old", () => {
  setShortcuts({ quickActions: "Ctrl+Shift+K" });
  expect(matches("quickActions", ctrl("K", { shiftKey: true }))).toBe(true);
  expect(matches("quickActions", ctrl("k"))).toBe(false);
  expect(withKeys("Quick Actions", "quickActions")).toBe("Quick Actions (Ctrl+Shift+K)");
});
test("a switched off shortcut matches nothing and has no label", () => {
  setShortcuts({ findInFile: null });
  expect(matches("findInFile", ctrl("f"))).toBe(false);
  expect(shortcutLabel("findInFile")).toBe("");
  expect(withKeys("Find in file", "findInFile")).toBe("Find in file");
});
test("unknown ids and bad stored values are ignored", () => {
  setShortcuts({ nonsense: "Ctrl+J", findInFile: 7, addToPrompt: {}, sketch: undefined } as never);
  expect(shortcutLabel("findInFile")).toBe("Ctrl+F");
  expect(shortcutLabel("addToPrompt")).toBe("Ctrl+L");
  expect(shortcutLabel("sketch")).toBe("Ctrl+Shift+D");
  for (const stored of [null, undefined, "Ctrl+J", 3]) setShortcuts(stored as never);
  expect(shortcutLabel("quickActions")).toBe("Ctrl+K");
});
test("tells subscribers about a change, until they leave", () => {
  const seen = vi.fn(), leave = subscribe(seen);
  setShortcuts({ sketch: null });
  leave();
  setShortcuts({});
  expect(seen).toHaveBeenCalledTimes(1);
});
test("nothing matches while new keys are being recorded", () => {
  setRecording(true);
  expect(matches("quickActions", ctrl("k"))).toBe(false);
  setRecording(false);
  expect(matches("quickActions", ctrl("k"))).toBe(true);
});

test.each(["K", "Shift+K", "Space", "Tab"])("refuses %s, which would type", chord => {
  expect(refusal("quickActions", chord)).toBe("Use Ctrl, Alt or an F key");
});
test.each([
  "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Alt+F4", "Alt+1", "Alt+9",
  "Ctrl++", "Ctrl+-", "Ctrl+=", "Ctrl+0", "Ctrl+Shift+_",
  "Enter", "Ctrl+Enter", "Escape", "Ctrl+Shift+Escape", "Alt+Backspace",
])("refuses the reserved %s", chord => {
  expect(refusal("quickActions", chord)).toBe("This one is reserved");
});
test("refuses Ctrl+Alt with a character, which is AltGr on AZERTY", () => {
  expect(refusal("quickActions", "Ctrl+Alt+E")).toBe("Ctrl+Alt types characters on some keyboards");
  expect(refusal("quickActions", "Ctrl+Alt+F5")).toBeNull();
});
test.each(["F1", "F24", "Shift+F5", "Alt+0", "Alt+K", "Ctrl+Shift+C", "Ctrl+8", "Cmd+J"])("allows %s", chord => {
  expect(refusal("quickActions", chord)).toBeNull();
});
test("refuses keys another action uses, and takes its own", () => {
  expect(refusal("quickActions", "Ctrl+L")).toBe("Used by Add to the prompt");
  expect(refusal("quickActions", "Ctrl+K")).toBeNull();
  setShortcuts({ addToPrompt: null });
  expect(refusal("quickActions", "Ctrl+L")).toBeNull();
});
test("on a Mac the tab keys and copy and paste are on Cmd", () => {
  vi.stubGlobal("navigator", { userAgent: "Macintosh" });
  expect(refusal("quickActions", "Cmd+3")).toBe("This one is reserved");
  expect(refusal("quickActions", "Cmd+C")).toBe("This one is reserved");
  expect(refusal("quickActions", "Alt+3")).toBeNull();
});

test("Ctrl+Tab goes to the tab used before, with Ctrl on a Mac too", () => {
  const tabKey = { key: "Tab", code: "Tab", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false };
  expect(matches("recentTab", tabKey, false)).toBe(true);
  expect(matches("recentTab", tabKey, true)).toBe(true);
  expect(SHORTCUTS.find(s => s.id === "recentTab")).toMatchObject({ group: "Everywhere", label: "Go to the tab used before" });
});
