import { expect, test } from "vitest";
import { panelShortcut } from "./panelKeys";

const key = (k: string, mods = {}) => ({ key: k, ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...mods });
const terminal = { isMac: false, inTerminal: true }, panel = { isMac: false, inTerminal: false };

test("Ctrl+Shift+P and Ctrl+Shift+F work everywhere", () => {
  for (const ctx of [terminal, panel]) {
    expect(panelShortcut(key("P", { shiftKey: true }), ctx)).toBe("files");
    expect(panelShortcut(key("F", { shiftKey: true }), ctx)).toBe("text");
  }
});
test("plain Ctrl+P stays with the program in the terminal", () => {
  expect(panelShortcut(key("p"), terminal)).toBeNull();
  expect(panelShortcut(key("p"), panel)).toBe("files");
});
test("plain Ctrl+F is not taken: the terminal and the file viewer use it", () => {
  expect(panelShortcut(key("f"), terminal)).toBeNull();
  expect(panelShortcut(key("f"), panel)).toBeNull();
});
test("macOS uses Cmd, and Alt combinations are ignored", () => {
  const cmd = { ctrlKey: false, metaKey: true };
  expect(panelShortcut(key("p", { ...cmd, shiftKey: true }), { isMac: true, inTerminal: true })).toBe("files");
  expect(panelShortcut(key("P", { shiftKey: true }), { isMac: true, inTerminal: true })).toBeNull();
  expect(panelShortcut(key("P", { shiftKey: true, altKey: true }), terminal)).toBeNull();
});
test("Ctrl+Shift+D draws; plain Ctrl+D stays end-of-input", () => {
  expect(panelShortcut(key("D", { shiftKey: true }), terminal)).toBe("sketch");
  expect(panelShortcut(key("d"), terminal)).toBeNull();
  expect(panelShortcut(key("d"), panel)).toBeNull();
});
