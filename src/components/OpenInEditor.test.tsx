// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { EditorButton, EditorMenuItems } from "./OpenInEditor";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let fail = false;
invoke.mockImplementation(async (command: string) => {
  if (command === "list_editors") return [{ id: "vscode", name: "VS Code" }, { id: "cursor", name: "Cursor" }];
  if (fail) throw "VS Code was not found";
});

async function show(element: React.ReactElement) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(element));
  const buttons = () => [...host.querySelectorAll("button")];
  const click = (i: number) => act(async () => buttons()[i].click());
  return { host, root, buttons, click };
}

test("menu entries open the path and close the menu; a failure stays in the menu", async () => {
  const done = vi.fn();
  const menu = await show(<EditorMenuItems path="C:\a b\x.ts" onDone={done} />);
  expect(menu.buttons().map(b => b.textContent)).toEqual(["Open in VS Code", "Open in Cursor"]);
  await menu.click(1);
  expect(invoke).toHaveBeenLastCalledWith("open_in_editor", { editor: "cursor", path: "C:\\a b\\x.ts", line: null });
  expect(done).toHaveBeenCalledTimes(1);

  fail = true;
  await menu.click(0);
  expect(menu.host.querySelector("[role=alert]")!.textContent).toBe("VS Code was not found");
  expect(done).toHaveBeenCalledTimes(1);
  act(() => menu.root.unmount());
});

test("the bar button opens the first editor at the line, and shows a failure beside it", async () => {
  fail = false;
  const bar = await show(<EditorButton path="/p/a.ts" line={() => 7} />);
  expect(bar.buttons().map(b => b.getAttribute("title"))).toEqual(["Open in VS Code"]);
  await bar.click(0);
  expect(invoke).toHaveBeenLastCalledWith("open_in_editor", { editor: "vscode", path: "/p/a.ts", line: 7 });
  expect(bar.host.querySelector("[role=alert]")).toBeNull();

  fail = true;
  await bar.click(0);
  expect(bar.host.querySelector("[role=alert]")!.textContent).toBe("VS Code was not found");
  act(() => bar.root.unmount());
});
