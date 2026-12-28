// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { EditorView } from "@codemirror/view";
import { useOpenFiles } from "../hooks/useOpenFiles";
import { dropTab, getDraft, unsaved } from "../lib/drafts";
import { openFile } from "../lib/openFiles";
import { setShortcuts } from "../lib/shortcuts";
import { FileViewer } from "./FileViewer";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./RenderedFile", () => ({ default: (p: any) => <div className="rendered" data-text={String(p.text)} data-version={p.version} data-unsaved={String(!!p.unsaved)} /> }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const A = "C:\\p\\a.txt", B = "C:\\p\\b.txt";
type File = { text: string; version: string; kind?: string; editable?: boolean; reason?: string; eol?: string };
let disk: Record<string, File>, root: Root, host: HTMLElement, files: ReturnType<typeof useOpenFiles>, visible: boolean;
const addToPrompt = vi.fn(), noop = () => {};

function App() {
  files = useOpenFiles("t");
  return (
    <div className="terminal-wrapper">
      <div className="terminal-container"><div className="xterm"><textarea className="terminal" /></div></div>
      {files.openFiles.active && <FileViewer tabId="t" state={files.openFiles} onChange={files.changeFiles} onRenamed={files.renameOpenFile} rootPath={"C:\\p"} repoRoot={"C:\\p"} visible={visible} theme="dark" onGitChanged={noop} onAddToPrompt={addToPrompt} onAddFiles={noop} onSketchImage={noop} onSketchDrawing={noop} />}
      <div className="terminal-side-panel"><div className="git-panel-header file-panel-header"><button className="in-list" /><input className="by-name" /><input className="box" type="checkbox" /></div></div>
      <div className="terminal-side-panel"><textarea className="commit" /></div>
      {files.question}
    </div>
  );
}
const draw = () => act(async () => root.render(<App />));
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const poll = async () => { await act(async () => { vi.advanceTimersByTime(1500); }); await settle(); };
const open = async (path: string, options: object = { keep: true }) => { act(() => files.changeFiles(s => openFile(s, path, options))); await settle(); };
const at = <T extends Element = HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent === text || b.title.startsWith(text) || b.getAttribute("aria-label") === text);
const click = async (text: string) => { await act(async () => button(text)!.click()); await settle(); };
const press = async (key: string, where: Element = document.body, mods = {}) => {
  const e = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true, ...mods });
  await act(async () => { where.dispatchEvent(e); });
  await settle();
  return e.defaultPrevented;
};
const view = () => EditorView.findFromDOM(at(".cm-editor"))!;
const text = () => view().state.doc.toString();
const type = async (insert: string, from = 0) => { await act(async () => view().dispatch({ changes: { from, insert } })); };
const editor = () => vi.waitFor(async () => { await settle(); expect(at(".cm-editor")).not.toBeNull(); });
const edit = async () => { await press("e"); await editor(); };
const saves = () => vi.mocked(invoke).mock.calls.filter(c => c[0] === "save_file").map(c => c[1] as any);
const bar = () => at(".edit-bar")?.querySelector("[role=status]")!.textContent;
const dotted = () => [...host.querySelectorAll(".file-tab.unsaved")].map(t => t.querySelector("span")!.textContent);
let version = 1;

beforeAll(() => import("./CodeEditor"));
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  version = 1;
  disk = { [A]: { text: "one\r\ntwo\r\n", version: "1", eol: "crlf" }, [B]: { text: "other", version: "1" } };
  addToPrompt.mockClear();
  // Checks the version as save.rs does.
  vi.mocked(invoke).mockReset().mockImplementation(async (command, args: any) => {
    if (command === "list_editors") return [];
    const file = disk[args?.path];
    if (command === "view_file") return !file ? { kind: "missing" } : args.known === file.version ? { kind: "unchanged", readOnly: file.reason === "read-only" } : { kind: "text", editable: true, eol: "lf", encoding: "utf8", size: 1, ...file };
    if (command !== "save_file") return null;
    if ((file?.version ?? "deleted") !== args.base) throw "changed";
    disk[args.path] = { ...file, text: args.text, version: `saved${++version}` };
    return disk[args.path].version;
  });
  // happy-dom sends this one while the editor is still at work; browsers send it afterwards.
  const send = document.dispatchEvent.bind(document);
  vi.spyOn(document, "dispatchEvent").mockImplementation(e => e.type === "selectionchange" || send(e));
  visible = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await draw();
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; dropTab("t"); setShortcuts({}); vi.useRealTimers(); vi.restoreAllMocks(); });

test("the pencil and Ctrl+E open the editor, and the file is kept", async () => {
  await open(A, {});
  expect(files.openFiles.files[0].preview).toBe(true);
  await click("Edit");
  await editor();
  expect(text()).toBe("one\ntwo\n");
  expect(files.openFiles.files[0].preview).toBe(false);
  expect(button("Edit")).toBeUndefined();
  expect(dotted()).toEqual([]);
  await click("Done");
  expect(at(".cm-editor")).toBeNull();
  await press("e", at(".in-list"));
  await editor();
});

test("Ctrl+S sends the text and the version it started from, and clears the dot", async () => {
  await open(A);
  await edit();
  await type("x");
  expect(dotted()).toEqual(["a.txt"]);
  expect(await press("s", at(".cm-content"))).toBe(true);
  expect(saves()).toEqual([{ path: A, text: "xone\ntwo\n", base: "1", format: { encoding: "utf8", eol: "crlf" } }]);
  expect(dotted()).toEqual([]);
  await poll();
  expect(text()).toBe("xone\ntwo\n");
  await type("y");
  await click("Save");
  expect(saves()[1]).toMatchObject({ text: "yxone\ntwo\n", base: "saved2" });
});

test("in the terminal, and in other panels, the keys are not ours", async () => {
  await open(A);
  for (const place of [".terminal", ".commit", ".by-name"]) expect(await press("e", at(place))).toBe(false);
  expect(at(".edit-bar")).toBeNull();
  await edit();
  await type("x");
  for (const place of [".terminal", ".commit", ".by-name"]) expect(await press("s", at(place))).toBe(false);
  expect(saves()).toEqual([]);
  // Nothing to save: still not the browser's own Save.
  await press("s", at(".in-list"));
  expect(saves()).toHaveLength(1);
  expect(await press("s", at(".in-list"))).toBe(true);
  expect(saves()).toHaveLength(1);
});

test("without unsaved text the editor takes what the agent wrote", async () => {
  await open(A);
  await edit();
  disk[A] = { text: "by the agent", version: "2" };
  await poll();
  expect(text()).toBe("by the agent");
  expect(bar()).toBe("");
  expect(dotted()).toEqual([]);
});

test("with unsaved text the user chooses; Ctrl+S waits for the answer; Keep my version saves over it", async () => {
  await open(A);
  await edit();
  await type("x");
  disk[A] = { text: "by the agent", version: "2" };
  await poll();
  expect(text()).toBe("xone\ntwo\n");
  expect(bar()).toBe("This file was changed by another program.");
  await press("s");
  expect(saves()).toEqual([]);
  expect(disk[A].text).toBe("by the agent");
  await click("Keep my version");
  expect(bar()).toBe("");
  await press("s");
  expect(saves()).toMatchObject([{ base: "2", text: "xone\ntwo\n" }]);
  expect(dotted()).toEqual([]);
});

test("a change found only by the save shows the same question; Use the new version drops the draft", async () => {
  await open(A);
  await edit();
  await type("x");
  disk[A] = { text: "by the agent", version: "2" };
  await press("s");
  expect(saves()).toHaveLength(1);
  expect(bar()).toBe("This file was changed by another program.");
  await click("Use the new version");
  expect(text()).toBe("by the agent");
  expect(unsaved("t")).toEqual([]);
});

test("a deleted file can be saved again; a failed save tells why and keeps the text", async () => {
  await open(A);
  await edit();
  await type("x");
  delete disk[A];
  await poll();
  expect(bar()).toBe("This file was deleted. Save creates it again.");
  expect(host.querySelector(".file-notice-error")).toBeNull();
  const real = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (c, a) => { if (c === "save_file") throw "Access is denied."; return real(c, a); });
  await click("Save");
  expect(at(".edit-bar [role=alert]").textContent).toBe("Access is denied.");
  expect(text()).toBe("xone\ntwo\n");
  vi.mocked(invoke).mockImplementation(real);
  await click("Save");
  expect(disk[A].text).toBe("xone\ntwo\n");
  expect(at(".edit-bar [role=alert]")).toBeNull();
  expect(saves()[saves().length - 1]).toMatchObject({ base: "deleted", format: { eol: "crlf" } });
});

test("the draft and the editor come back with the file, and what changed meanwhile is noticed", async () => {
  await open(A);
  await edit();
  await type("x");
  await open(B);
  expect(at(".cm-editor")).toBeNull();
  expect(dotted()).toEqual(["a.txt"]);
  disk[A] = { text: "by the agent", version: "2" };
  await open(A);
  await editor();
  expect(text()).toBe("xone\ntwo\n");
  expect(bar()).toBe("This file was changed by another program.");
});

test("a file deleted while another was shown keeps its draft", async () => {
  await open(A);
  await edit();
  await type("x");
  await open(B);
  delete disk[A];
  await open(A);
  await editor();
  expect(text()).toBe("xone\ntwo\n");
  expect(bar()).toContain("This file was deleted.");
});

test("a hidden tab does not look at the file, and looks at once when it is shown", async () => {
  await open(A);
  await edit();
  await type("x");
  visible = false;
  await draw();
  disk[A] = { text: "by the agent", version: "2" };
  await poll();
  expect(getDraft("t", A)!.theirs).toBeUndefined();
  visible = true;
  await draw();
  await settle();
  expect(bar()).toBe("This file was changed by another program.");
});

test("Done keeps unsaved text, shown in the source view, and it can still be saved", async () => {
  await open(A);
  await edit();
  await type("x");
  await click("Done");
  expect(at(".code-view").textContent).toContain("xone");
  expect(button("Done")).toBeUndefined();
  expect(dotted()).toEqual(["a.txt"]);
  await press("s");
  expect(disk[A].text).toBe("xone\ntwo\n");
  expect(at(".edit-bar")).toBeNull();
  expect(at(".code-view").textContent).toContain("xone");
});

test("Ctrl+Shift+V shows the draft rendered and comes back to the editor", async () => {
  disk["C:\\p\\a.md"] = { text: "# a", version: "1" };
  await open("C:\\p\\a.md");
  await edit();
  await type("draft ");
  await press("V", at(".cm-content"), { shiftKey: true });
  expect(at(".rendered").dataset).toMatchObject({ text: "draft # a", unsaved: "true" });
  await press("s");
  expect(saves()).toHaveLength(1);
  await press("V", document.body, { shiftKey: true });
  await editor();
  expect(text()).toBe("draft # a");
});

test("closing a file with unsaved text asks, by its button and by the middle button", async () => {
  await open(A);
  await edit();
  await type("x");
  await act(async () => at(".file-tab button").click());
  expect(document.querySelector("[role=alertdialog]")!.textContent).toContain("a.txt has unsaved changes");
  await click("Keep editing");
  expect(text()).toBe("xone\ntwo\n");
  await act(async () => { at(".file-tab").dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true })); });
  await click("Discard");
  expect(files.openFiles.files).toEqual([]);
  await open(A);
  expect(at(".code-view").textContent).toContain("one");
  expect(at(".code-view").textContent).not.toContain("xone");
});

test("what can't be edited has no pencil and says why", async () => {
  disk[A] = { text: "caf\uFFFD", version: "1", editable: false, reason: "characters that can't be read" };
  await open(A);
  expect(button("Edit")).toBeUndefined();
  expect(at(".file-bar [role=img]").title).toBe("This file can't be edited here: characters that can't be read");
  await press("e");
  expect(getDraft("t", A)).toBeUndefined();
  disk[B] = { text: "", version: "1", kind: "binary" };
  await open(B);
  expect(at(".file-bar [role=img]").title).toBe("Only text files can be edited");
});

test("a mixed file says before the first save what it will get", async () => {
  disk[A] = { text: "a\r\nb\r\nc\n", version: "1", eol: "mixed" };
  await open(A);
  await edit();
  expect(bar()).toBe("This file mixes line endings. Save makes them all CRLF.");
  await type("x");
  await press("s");
  expect(bar()).toBe("");
});

test("the find and prompt keys work in the editor", async () => {
  await open(A);
  await edit();
  await press("f", at(".cm-content"));
  expect(at(".cm-search")).not.toBeNull();
  await act(async () => view().dispatch({ selection: { anchor: 0, head: 6 } }));
  await press("l", at(".cm-content"));
  expect(addToPrompt).toHaveBeenCalledWith(A, { start: 1, end: 2 });
});

test("a jump to a line goes there in the editor too", async () => {
  await open(A);
  await edit();
  await open(A, { keep: true, line: 2 });
  expect(view().state.doc.lineAt(view().state.selection.main.head).number).toBe(2);
});

test("a reader who was not editing sees new versions as before", async () => {
  await open(A);
  disk[A] = { text: "new", version: "2" };
  await poll();
  expect(at(".code-view").textContent).toBe("new");
});

test("the pencil follows the read-only flag, which gives no new version", async () => {
  disk[A] = { text: "one", version: "1", editable: false, reason: "read-only" };
  await open(A);
  expect(at(".file-bar [role=img]").title).toBe("This file can't be edited here: read-only");
  disk[A] = { text: "one", version: "1" };
  await poll();
  expect(button("Edit")).toBeDefined();
  disk[A] = { text: "one", version: "1", editable: false, reason: "read-only" };
  await poll();
  expect(button("Edit")).toBeUndefined();
});

test("after Done and a save the saved text shows at once, and an edit starts from it", async () => {
  await open(A);
  await edit();
  await type("x");
  await click("Done");
  const real = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation((c, a) => c === "view_file" ? new Promise(() => {}) : real(c, a)); // a slow disk
  await press("s");
  expect(at(".edit-bar")).toBeNull();
  expect(at(".code-view").textContent).toContain("xone");
  vi.mocked(invoke).mockImplementation(real);
  await edit();
  await type("y");
  await poll();
  expect(text()).toBe("yxone\ntwo\n");
  expect(bar()).toBe("");
});
