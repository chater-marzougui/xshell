// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { appKeysFor, focusedPreview, onPreviewFocus, pressInPreview, type FrameKey } from "./previewFrame";
import { matches } from "./shortcuts";
import { tabSlot } from "./tabNames";

(window as any).happyDOM.settings.enableIframePageLoading = true;
let frame: HTMLIFrameElement, body: HTMLElement, heard: KeyboardEvent[], use: (e: KeyboardEvent) => void;
const listen = (e: KeyboardEvent) => { heard.push(e); use(e); };
const press = (vk: number, char: string, more: Partial<FrameKey> = {}) => pressInPreview({ vk, char, ctrl: false, shift: false, alt: false, meta: false, repeat: false, taken: false, ...more });

beforeEach(() => {
  document.body.innerHTML = '<textarea></textarea><iframe class="other"></iframe><div class="file-body" tabindex="-1"><div class="file-frame"><iframe></iframe></div></div>';
  frame = document.querySelector<HTMLIFrameElement>(".file-frame iframe")!;
  body = document.querySelector<HTMLElement>(".file-body")!;
  heard = [];
  use = () => {};
  window.addEventListener("keydown", listen, true);
  frame.focus();
});
afterEach(() => { window.removeEventListener("keydown", listen, true); document.body.innerHTML = ""; });

test("a key pressed in a preview reaches the page's listeners, from the frame", () => {
  press(0x56, "V", { ctrl: true, shift: true });
  expect(heard).toHaveLength(1);
  expect(heard[0].target).toBe(frame);
  expect(heard[0]).toMatchObject({ key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, repeat: false, cancelable: true });
  expect(matches("toggleRendered", heard[0], false)).toBe(true);
  press(0x09, "\t", { ctrl: true, repeat: true });
  expect(matches("recentTab", heard[1], false)).toBe(true);
  expect(heard[1].repeat).toBe(true);
  press(0x72, "");
  expect(matches("findInTerminal", heard[2], false)).toBe(true);
});

test("a digit is known by its key, also where the layout types something else", () => {
  press(0x31, "&", { alt: true });
  expect(heard[0]).toMatchObject({ key: "&", code: "Digit1" });
  expect(tabSlot(heard[0], false)).toBe(0);
});

test("the focus leaves the frame only for a key that was used", () => {
  press(0x43, "c", { ctrl: true });
  expect(document.activeElement).toBe(frame);
  use = e => e.preventDefault();
  press(0x4b, "k", { ctrl: true });
  expect(document.activeElement).toBe(body);
});

test("a listener that moved the focus itself is left alone", () => {
  const field = document.querySelector("textarea")!;
  use = e => { e.preventDefault(); field.focus(); };
  press(0x4b, "k", { ctrl: true });
  expect(document.activeElement).toBe(field);
});

test("nothing happens while the page has the focus, or another frame", () => {
  for (const selector of ["textarea", ".other"]) {
    document.querySelector<HTMLElement>(selector)!.focus();
    expect(focusedPreview()).toBeNull();
    press(0x4b, "k", { ctrl: true });
  }
  expect(heard).toEqual([]);
});

test("characters typed with AltGr, and keys without a name, are not shortcuts", () => {
  press(0x45, "e", { ctrl: true, alt: true });
  press(0xdd, "", { ctrl: true });
  expect(heard).toEqual([]);
  press(0x74, "", { ctrl: true, alt: true });
  expect(heard.map(e => e.key)).toEqual(["F5"]);
});

test("a click in a preview is noticed when the window loses the focus to it", async () => {
  const seen = vi.fn();
  const stop = onPreviewFocus(seen);
  const blur = async () => { window.dispatchEvent(new Event("blur")); await new Promise(r => setTimeout(r, 5)); };
  await blur();
  expect(seen.mock.calls).toEqual([[frame]]);
  document.querySelector("textarea")!.focus();
  await blur();
  frame.focus();
  stop();
  await blur();
  expect(seen).toHaveBeenCalledTimes(1);
});

test("the browser leaves the app's keys alone, but a PDF keeps its own search", () => {
  const page = appKeysFor(false), pdf = appKeysFor(true);
  expect(page).toEqual(expect.arrayContaining(["Ctrl+P", "Ctrl+Shift+P", "Ctrl+Tab", "Ctrl+Shift+V", "Ctrl+F"]));
  expect(pdf).toEqual(expect.arrayContaining(["Ctrl+P", "Ctrl+Shift+P"]));
  for (const own of ["Ctrl+F", "Ctrl+S", "Ctrl+E"]) expect(pdf).not.toContain(own);
  expect(page).not.toContain("F3"); // only for the terminal
});

test("a key taken from the browser is never lost, also when the preview has just gone", () => {
  document.querySelector("textarea")!.focus();
  press(0x50, "p", { ctrl: true });
  expect(heard).toHaveLength(0);
  press(0x50, "p", { ctrl: true, taken: true });
  expect(heard).toHaveLength(1);
  expect(heard[0].target).toBe(document.querySelector("textarea"));
});
