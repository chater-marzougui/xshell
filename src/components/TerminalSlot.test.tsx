// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { TerminalSlot } from "./TerminalSlot";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; });

test("a terminal leaves its slot before the slot goes, and is in the next one", () => {
  document.body.innerHTML = '<div id="root"></div><div data-terminal-parking><div data-terminal-host="t"></div><div data-terminal-host="u"></div></div>';
  const root = createRoot(document.getElementById("root")!);
  const host = document.querySelector("[data-terminal-host=t]")!;
  const left: boolean[] = [];
  const parent = () => host.parentElement!;
  // Twice at the start in development, where effects run, stop and run again.
  act(() => root.render(<StrictMode><section><TerminalSlot tabId="t" /></section></StrictMode>));
  expect(parent().dataset.terminalSlot).toBe("t");
  const slot = parent();
  const parking = document.querySelector("[data-terminal-parking]")!;
  const insert = parking.insertBefore;
  parking.insertBefore = parking.appendChild = ((node: Node) => { left.push(slot.isConnected); return insert.call(parking, node, null); }) as any;
  act(() => root.render(<StrictMode><main><TerminalSlot tabId="t" /></main></StrictMode>));
  expect(left[0]).toBe(true);
  expect(parent()).not.toBe(slot);
  expect(parent().dataset.terminalSlot).toBe("t");
  act(() => root.render(<StrictMode />));
  expect(parent()).toBe(parking);
});
