// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { setRecording } from "../lib/shortcuts";
import { useTabShortcuts } from "./useTabShortcuts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("Alt and a digit never reach the terminal, even without such a tab", () => {
  const select = vi.fn(), terminal = vi.fn();
  const Bar = () => { useTabShortcuts(["a", "b"], select, false); return null; };
  const host = document.body.appendChild(document.createElement("div"));
  host.addEventListener("keydown", terminal);
  const root = createRoot(host);
  act(() => root.render(<Bar />));
  const press = (code: string, altKey = true) => act(() => { host.dispatchEvent(new KeyboardEvent("keydown", { code, key: "x", altKey, bubbles: true, cancelable: true })); });
  press("Digit2");
  press("Digit6");
  expect(select.mock.calls).toEqual([["b"]]);
  expect(terminal).not.toHaveBeenCalled();
  press("KeyF");
  press("Digit2", false);
  expect(terminal).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});

test("Alt and a digit do nothing while new keys are being recorded", () => {
  const select = vi.fn(), recorder = vi.fn();
  const Bar = () => { useTabShortcuts(["a"], select, false); return null; };
  const host = document.body.appendChild(document.createElement("div"));
  host.addEventListener("keydown", recorder);
  const root = createRoot(host);
  act(() => root.render(<Bar />));
  setRecording(true);
  act(() => { host.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1", key: "1", altKey: true, bubbles: true, cancelable: true })); });
  setRecording(false);
  expect(select).not.toHaveBeenCalled();
  expect(recorder).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
