// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { QuickOpen } from "./QuickOpen";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [{ path: "C:\\a.ts", name: "a.ts", rel: "a.ts", is_dir: false }] }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("Enter opens the file and is not typed into the terminal that gets the focus", async () => {
  const open = vi.fn(), host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  await act(async () => root.render(<QuickOpen root="C:\" includeIgnored={false} onOpen={open} onClose={() => {}} />));
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  act(() => { host.querySelector("input")!.dispatchEvent(enter); });
  expect(open).toHaveBeenCalledWith("C:\\a.ts");
  expect(enter.defaultPrevented).toBe(true);
  act(() => root.unmount());
});
