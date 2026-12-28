// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { editorEntries, firstVisibleLine, isDeleted, joinRepo, loadEditors } from "./editors";

const invoke = vi.hoisted(() => vi.fn(async () => [{ id: "vscode", name: "VS Code" }]));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const code = { id: "vscode", name: "VS Code" }, cursor = { id: "cursor", name: "Cursor" };

test("one menu entry for each installed editor", () => {
  expect(editorEntries([])).toEqual([]);
  expect(editorEntries([code])).toEqual([{ id: "vscode", label: "Open in VS Code" }]);
  expect(editorEntries([code, cursor])).toEqual([{ id: "vscode", label: "Open in VS Code" }, { id: "cursor", label: "Open in Cursor" }]);
});

test("the installed editors are asked for once", async () => {
  expect(await loadEditors()).toEqual([code]);
  expect(await loadEditors()).toEqual([code]);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test("a path in a repository becomes a full path", () => {
  expect(joinRepo("C:/a b/repo", "src/é & co.ts")).toBe("C:/a b/repo/src/é & co.ts");
  expect(joinRepo("C:\\a\\repo", "src/a.ts")).toBe("C:\\a\\repo\\src\\a.ts");
  expect(joinRepo("/home/me/repo", "src/a.ts")).toBe("/home/me/repo/src/a.ts");
});

test("a deleted file is not there to open", () => {
  const file = (staged: string, unstaged: string) => ({ path: "a", staged, unstaged });
  expect([file("D", " "), file(" ", "D"), file("M", "D")].map(isDeleted)).toEqual([true, true, true]);
  expect([file("M", " "), file(" ", "M"), file("?", "?"), file("U", "D"), file("D", "U")].map(isDeleted)).toEqual([false, false, false, false, false]);
});

test("the first line in sight of the code view", () => {
  const root = document.body.appendChild(document.createElement("div"));
  expect(firstVisibleLine(root)).toBeUndefined();
  root.innerHTML = `<div class="code-view"><div class="code-chunk"><div class="code-line" data-n="1"></div></div><div class="code-chunk"><div class="code-line" data-n="2"></div><div class="code-line" data-n="3"></div></div></div>`;
  const bottom = (selector: string, value: number) => root.querySelectorAll(selector).forEach(e => { e.getBoundingClientRect = () => ({ bottom: value }) as DOMRect; });
  root.querySelector(".code-view")!.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
  bottom(".code-chunk:nth-child(1), [data-n='1']", 90);
  bottom(".code-chunk:nth-child(2)", 140);
  bottom("[data-n='2']", 101);
  bottom("[data-n='3']", 119);
  // A line with only a sliver left in sight is not the first one.
  expect(firstVisibleLine(root)).toBe(3);
});
