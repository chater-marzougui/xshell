// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { rememberFocus } from "./viewerFocus";

(window as any).happyDOM.settings.enableIframePageLoading = true;
const at = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const toTerminal = vi.fn(() => at(".tab .terminal").focus());
let focus: ReturnType<typeof rememberFocus>;
// Hiding the tab takes the focus away, and tells nobody.
const comeBack = (active = true) => { (document.activeElement as HTMLElement | null)?.blur(); toTerminal.mockClear(); focus.giveBack(active, toTerminal); };

beforeEach(() => {
  document.body.innerHTML = `<input class="sidebar"><div class="tab"><textarea class="terminal"></textarea><input class="tree">
    <div class="file-body sketch" tabindex="-1" style="display: none"></div>
    <div class="file-body shown" tabindex="-1"><textarea class="editor"></textarea><div class="file-frame"><iframe></iframe></div></div></div>
    <div class="file-body elsewhere" tabindex="-1"></div>`;
  focus = rememberFocus(at(".tab"));
});
afterEach(() => { focus.stop(); document.body.innerHTML = ""; });

test("the editor has the focus again when its tab comes back", () => {
  at(".editor").focus();
  comeBack();
  expect(document.activeElement).toBe(at(".editor"));
  expect(toTerminal).not.toHaveBeenCalled();
});

test("also when something outside the tab had it in between", () => {
  at(".editor").focus();
  at(".sidebar").focus();
  comeBack();
  expect(document.activeElement).toBe(at(".editor"));
});

test("the terminal has it when it had it, or the file list, or nothing yet", () => {
  comeBack();
  expect(toTerminal).toHaveBeenCalledTimes(1);
  for (const place of [".terminal", ".tree"]) {
    at(".editor").focus();
    at(place).focus();
    comeBack();
    expect(toTerminal).toHaveBeenCalledTimes(1);
  }
});

test("the viewer has it when the place itself is gone, the terminal when the viewer is", () => {
  at(".editor").focus();
  at(".editor").remove();
  comeBack();
  expect(document.activeElement).toBe(at(".shown"));
  at(".shown").remove();
  at(".sketch").remove();
  comeBack();
  expect(toTerminal).toHaveBeenCalledTimes(1);
});

test("a clicked preview counts, and the viewer around it gets the keys", async () => {
  const seen = vi.spyOn(document, "activeElement", "get").mockReturnValue(at("iframe"));
  window.dispatchEvent(new Event("blur"));
  await new Promise(r => setTimeout(r, 5));
  seen.mockRestore();
  comeBack();
  expect(document.activeElement).toBe(at(".shown"));
});

test("in a group only the active pane takes the focus to its viewer, and no terminal takes it from there", () => {
  at(".editor").focus();
  comeBack(false);
  expect(toTerminal).toHaveBeenCalledTimes(1);
  at(".elsewhere").focus();
  toTerminal.mockClear();
  focus.giveBack(false, toTerminal);
  expect(toTerminal).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(at(".elsewhere"));
});
