// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { dropTab, setDraft } from "../lib/drafts";
import { useNoReload } from "./useNoReload";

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
