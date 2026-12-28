// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { dropTab, setDraft } from "../lib/drafts";
import { allowUnload, useNoReload } from "./useNoReload";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("the keys that reload the page do nothing while there is unsaved text", () => {
  const Probe = () => { useNoReload(); return null; };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  const stopped = (key: string, mods = {}) => { const e = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...mods }); document.body.dispatchEvent(e); return e.defaultPrevented; };
  expect(stopped("F5")).toBe(false);
  setDraft("t", "a", { text: "x", base: "1", original: "" });
  expect([stopped("F5"), stopped("F5", { ctrlKey: true }), stopped("r", { ctrlKey: true }), stopped("R", { ctrlKey: true, shiftKey: true }), stopped("r")]).toEqual([true, true, true, true, false]);
  dropTab("t");
  act(() => root.unmount());
});

// A frame or the browser's menu reloads without a key that this page sees.
test("any other reload is asked about while there is unsaved text, and closing on purpose is not", () => {
  const Probe = () => { useNoReload(); return null; };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  const added = vi.spyOn(window, "addEventListener"), removed = vi.spyOn(window, "removeEventListener");
  const unload = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  expect(unload()).toBe(false);
  setDraft("t", "a", { text: "x", base: "1", original: "" });
  expect(added).toHaveBeenCalledWith("beforeunload", expect.anything());
  expect(unload()).toBe(true);
  allowUnload(true);
  expect(unload()).toBe(false);
  allowUnload(false);
  expect(unload()).toBe(true);
  setDraft("t", "a", { text: "x", base: "2", original: "x" });
  expect(removed).toHaveBeenCalledWith("beforeunload", expect.anything());
  expect(unload()).toBe(false);
  setDraft("t", "a", { text: "y", base: "2", original: "x" });
  act(() => root.unmount());
  expect(unload()).toBe(false);
  dropTab("t");
  vi.restoreAllMocks();
});
