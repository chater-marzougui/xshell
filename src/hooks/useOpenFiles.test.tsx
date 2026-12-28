// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { dropTab, getDraft, setDraft } from "../lib/drafts";
import { closeFile, openFile, renameFile, type OpenFiles } from "../lib/openFiles";
import { useOpenFiles } from "./useOpenFiles";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, out: ReturnType<typeof useOpenFiles>;
const Probe = () => { out = useOpenFiles("t"); return <>{out.question}</>; };
const change = (update: (s: OpenFiles) => OpenFiles) => act(() => out.changeFiles(update));
const write = (path: string, text = "mine") => act(() => setDraft("t", path, { text, base: "1", original: "one", editing: true }));
const files = () => out.openFiles.files.map(f => f.path);
const dialog = () => document.querySelector("[role=alertdialog]");
const answer = (text: string) => act(() => [...document.querySelectorAll("button")].find(b => b.textContent === text)!.click());

beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); act(() => root.render(<Probe />)); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; dropTab("t"); });

test("closing a file asks when it has unsaved text", () => {
  change(s => openFile(s, "C:\\p\\a.ts", { keep: true }));
  write("C:\\p\\a.ts");
  change(s => closeFile(s, "C:\\p\\a.ts"));
  expect(dialog()!.textContent).toBe("a.ts has unsaved changesKeep editingDiscard");
  answer("Keep editing");
  expect(dialog()).toBeNull();
  expect(files()).toEqual(["C:\\p\\a.ts"]);
  expect(getDraft("t", "C:\\p\\a.ts")!.text).toBe("mine");
  change(s => closeFile(s, "C:\\p\\a.ts"));
  answer("Discard");
  expect(files()).toEqual([]);
  expect(getDraft("t", "C:\\p\\a.ts")).toBeUndefined();
});

test("without unsaved text it closes at once, and the edit ends", () => {
  change(s => openFile(s, "a", { keep: true }));
  write("a", "one");
  change(s => closeFile(s, "a"));
  expect(dialog()).toBeNull();
  expect(getDraft("t", "a")).toBeUndefined();
});

test("a preview tab is not replaced while it has unsaved text", () => {
  change(s => openFile(s, "a"));
  write("a");
  change(s => openFile(s, "b", { line: 3 }));
  expect(dialog()).not.toBeNull();
  expect(files()).toEqual(["a"]);
  answer("Discard");
  expect(files()).toEqual(["b"]);
  expect(out.openFiles.target!.line).toBe(3);
});

test("the changes of a file can be closed without a question about the file", () => {
  change(s => openFile(s, "a", { keep: true }));
  change(s => openFile(s, "a", { keep: true, diff: "unstaged" }));
  write("a");
  change(s => closeFile(s, "unstaged:a"));
  expect(dialog()).toBeNull();
  expect(files()).toEqual(["a"]);
});

test("a renamed file keeps its unsaved text", () => {
  change(s => openFile(s, "a", { keep: true }));
  write("a");
  act(() => out.renameOpenFile("a", "b"));
  expect(dialog()).toBeNull();
  expect(files()).toEqual(["b"]);
  expect(getDraft("t", "b")!.text).toBe("mine");
  // Renamed by a way that knows nothing of drafts: asked, not lost.
  change(s => renameFile(s, "b", "c"));
  expect(dialog()).not.toBeNull();
});

test("two changes at once build on each other", () => {
  act(() => { out.changeFiles(s => openFile(s, "a", { keep: true })); out.changeFiles(s => openFile(s, "b", { keep: true })); });
  expect(files()).toEqual(["a", "b"]);
});
