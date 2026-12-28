// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { isRecording, setShortcuts, shortcutLabel } from "../lib/shortcuts";
import { ShortcutSettings } from "./ShortcutSettings";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function open() {
  const saved = vi.fn(setShortcuts);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(<ShortcutSettings onChange={saved} />));
  const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label^="${name}"]`)!;
  const click = (name: string) => act(() => { button(name).click(); });
  const press = (key: string, mods = {}) => act(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })); });
  const why = () => host.querySelector("[role=alert]")?.textContent ?? null;
  return { host, root, saved, button, click, press, why };
}
afterEach(() => { document.body.innerHTML = ""; setShortcuts({}); });

test("lists every shortcut by group, with the one that can't be changed", () => {
  const { host, root } = open();
  expect([...host.querySelectorAll(".settings-section-title")].map(e => e.textContent)).toEqual(["Everywhere", "Files", "Terminal"]);
  expect(host.querySelectorAll(".shortcut-row")).toHaveLength(10);
  expect(host.textContent).toContain("Alt+1 to 9 goes to a tab. This one can't be changed.");
  act(() => root.unmount());
});
test("records the next chord and saves it", () => {
  const { root, saved, button, click, press } = open();
  click("Quick actions:");
  expect(button("Quick actions:").textContent).toBe("Press the new keys…");
  expect(isRecording()).toBe(true);
  press("Control", { ctrlKey: true });
  expect(saved).not.toHaveBeenCalled();
  press("J", { ctrlKey: true, shiftKey: true });
  expect(saved).toHaveBeenLastCalledWith({ quickActions: "Ctrl+Shift+J" });
  expect(button("Quick actions:").textContent).toBe("Ctrl+Shift+J");
  expect(isRecording()).toBe(false);
  act(() => root.unmount());
});
test("says why keys are refused and keeps recording", () => {
  const { root, saved, click, press, why } = open();
  click("Quick actions:");
  press("l", { ctrlKey: true });
  expect(why()).toBe("Used by Add to the prompt");
  expect(isRecording()).toBe(true);
  press("&", { code: "Digit1", altKey: true });
  expect(why()).toBe("This one is reserved");
  expect(saved).not.toHaveBeenCalled();
  press("j", { ctrlKey: true });
  expect(why()).toBeNull();
  expect(shortcutLabel("quickActions")).toBe("Ctrl+J");
  act(() => root.unmount());
});
test("Escape and leaving the row cancel", () => {
  const { root, saved, button, click, press } = open();
  click("Quick actions:");
  press("Escape");
  expect(isRecording()).toBe(false);
  expect(button("Quick actions:").textContent).toBe("Ctrl+K");
  click("Quick actions:");
  act(() => button("Find files:").focus());
  expect(isRecording()).toBe(false);
  press("j", { ctrlKey: true });
  expect(saved).not.toHaveBeenCalled();
  act(() => root.unmount());
});
test("leaving the page stops recording", () => {
  const { root, click } = open();
  click("Quick actions:");
  act(() => root.unmount());
  expect(isRecording()).toBe(false);
});
test("turns one off, resets it, and resets all", () => {
  const { host, root, saved, button, click } = open();
  expect(button("Reset Find in file")).toBeNull();
  click("Turn off Find in file");
  expect(saved).toHaveBeenLastCalledWith({ findInFile: null });
  expect(button("Find in file:").textContent).toBe("Off");
  expect(button("Turn off Find in file")).toBeNull();
  click("Turn off Quick actions");
  click("Reset Find in file");
  expect(saved).toHaveBeenLastCalledWith({ quickActions: null });
  act(() => [...host.querySelectorAll("button")].find(b => b.textContent === "Reset all")!.click());
  expect(saved).toHaveBeenLastCalledWith({});
  expect(button("Quick actions:").textContent).toBe("Ctrl+K");
  act(() => root.unmount());
});
test("won't reset onto keys another action has taken since", () => {
  const { root, saved, click, why } = open();
  act(() => setShortcuts({ addToPrompt: null, findInFile: "Ctrl+L" }));
  click("Reset Add to the prompt");
  expect(why()).toBe("Used by Find in file");
  expect(saved).not.toHaveBeenCalled();
  act(() => root.unmount());
});
test("the message of a refused reset goes when the focus leaves the row", () => {
  const { root, button, click, why } = open();
  act(() => setShortcuts({ addToPrompt: null, findInFile: "Ctrl+L" }));
  act(() => button("Reset Add to the prompt").focus());
  click("Reset Add to the prompt");
  act(() => button("Add to the prompt:").focus());
  expect(why()).toBe("Used by Find in file");
  act(() => button("Find files:").focus());
  expect(why()).toBeNull();
  act(() => root.unmount());
});
