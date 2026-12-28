// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { setShortcuts } from "../lib/shortcuts";
import { FileViewer } from "./FileViewer";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (command: string) => command === "list_editors" ? [] : { kind: "text", text: "one", version: "1", editable: true, eol: "lf", encoding: "utf8" }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("an open file follows changed shortcuts, in its tooltips and its keys", async () => {
  const add = vi.fn(), noop = () => {};
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<FileViewer tabId="t" onRenamed={noop} state={{ files: [{ path: "C:\\p\\a.txt" }], active: "C:\\p\\a.txt" } as never} onChange={noop} rootPath="C:\\p" repoRoot="C:\\p" visible theme="dark" onGitChanged={noop} onAddToPrompt={add} onAddFiles={noop} onSketchImage={noop} onSketchDrawing={noop} />));
  const titles = () => [...host.querySelectorAll(".file-bar button")].map(b => b.getAttribute("title"));
  const press = (key: string, mods = {}) => act(() => { host.querySelector(".file-body")!.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true, ...mods })); });
  expect(titles()).toEqual(expect.arrayContaining(["Add to the prompt (Ctrl+L)", "Find in file (Ctrl+F)"]));

  act(() => setShortcuts({ addToPrompt: "Ctrl+Shift+L", findInFile: null }));
  expect(titles()).toEqual(expect.arrayContaining(["Add to the prompt (Ctrl+Shift+L)", "Find in file"]));
  press("l");
  press("f");
  expect(add).not.toHaveBeenCalled();
  expect(host.querySelector("input")).toBeNull();
  press("L", { shiftKey: true });
  expect(add).toHaveBeenCalledTimes(1);

  act(() => setShortcuts({}));
  press("f");
  expect(host.querySelector("input[aria-label='Find in file']")).not.toBeNull();
  act(() => root.unmount());
});
