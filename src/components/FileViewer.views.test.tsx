// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { closeFile, NO_FILES, openFile, type OpenFiles } from "../lib/openFiles";
import { setShortcuts } from "../lib/shortcuts";
import { FileViewer } from "./FileViewer";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./RenderedFile", () => ({ default: (p: any) => <div className="rendered" data-rendering={p.rendering} data-text={String(p.text)}><button className="wrong" onClick={p.onShowSource} /><button className="link" onClick={() => p.onOpen("C:\\p\\other.md")} /></div> }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement, root: Root, state: OpenFiles, visible: boolean;
const onSketchImage = vi.fn(), noop = () => {};
const draw = () => act(async () => root.render(
  <div className="terminal-wrapper">
    <div className="xterm"><textarea className="terminal" /></div>
    <div className="file-tree" tabIndex={0} /><input className="search" /><input className="box" type="checkbox" /><div className="editor" contentEditable suppressContentEditableWarning />
    {state.active && <FileViewer tabId="t" onRenamed={noop} state={state} onChange={update => { state = update(state); }} rootPath={"C:\\p"} repoRoot={"C:\\p"} visible={visible} theme="dark" onGitChanged={noop} onAddToPrompt={noop} onAddFiles={noop} onSketchImage={onSketchImage} onSketchDrawing={noop} />}
  </div>));
const open = async (name: string, options = {}) => { state = openFile(state, `C:\\p\\${name}`, { keep: true, ...options }); await draw(); };
const press = async (where: Element, init = {}) => {
  const event = new KeyboardEvent("keydown", { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...init });
  const reached = vi.fn();
  where.addEventListener("keydown", reached, { once: true });
  await act(async () => { where.dispatchEvent(event); });
  where.removeEventListener("keydown", reached);
  return { handled: event.defaultPrevented, reached: reached.mock.calls.length > 0 };
};
const HANDLED = { handled: true, reached: false }, LEFT = { handled: false, reached: true };
const rendered = () => !!host.querySelector(".rendered");
const at = (selector: string) => host.querySelector(selector)!;
const titles = () => [...host.querySelectorAll(".file-bar button")].map(b => b.getAttribute("title"));

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockImplementation(async (command, args: any) => {
    if (command === "list_editors") return [];
    if (command !== "view_file") return null;
    if (/png$/.test(args.path)) return { kind: "image", version: "1" };
    if (/pdf$/.test(args.path)) return { kind: "document", size: 5, version: "1" };
    return { kind: "text", text: "one\ntwo", version: "1", editable: true, eol: "lf", encoding: "utf8" };
  });
  state = NO_FILES; visible = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); setShortcuts({}); });

test("the shortcut switches from anywhere in the tab but the terminal and text fields", async () => {
  await open("a.md");
  expect(rendered()).toBe(true);
  expect(titles()).toContain("Show source (Ctrl+Shift+V)");
  expect(await press(at(".file-tree"))).toEqual(HANDLED);
  expect(rendered()).toBe(false);
  expect(titles()).toContain("Show formatted (Ctrl+Shift+V)");
  for (const place of [".terminal", ".search"]) expect(await press(at(place))).toEqual(LEFT);
  expect(rendered()).toBe(false);
  for (const place of [document.body, at(".file-body"), at(".box"), at(".editor")]) {
    const before = rendered();
    expect((await press(place)).handled).toBe(true);
    expect(rendered()).toBe(!before);
  }
});

test("a held key switches once, other keys and other tabs do nothing", async () => {
  await open("a.md");
  expect(await press(at(".file-tree"), { repeat: true })).toEqual(HANDLED);
  expect(await press(at(".file-tree"), { shiftKey: false, key: "v" })).toEqual(LEFT);
  const outside = document.body.appendChild(document.createElement("button"));
  expect(await press(outside)).toEqual(LEFT);
  outside.remove();
  expect(rendered()).toBe(true);
  visible = false;
  await draw();
  expect(await press(at(".file-tree"))).toEqual(LEFT);
  expect(rendered()).toBe(true);
});

test("files with one view leave the keys alone", async () => {
  for (const name of ["a.ts", "a.png", "a.pdf"]) {
    await open(name);
    expect(await press(at(".file-tree"))).toEqual(LEFT);
    expect(titles().filter(t => /source|formatted/.test(t ?? ""))).toEqual([]);
  }
  expect(at(".rendered").getAttribute("data-rendering")).toBe("pdf");
  expect(at(".rendered").getAttribute("data-text")).toBe("null");
});

test("the choice stays with a file until it is closed", async () => {
  await open("a.html");
  expect(rendered()).toBe(false);
  await press(at(".file-tree"));
  await open("b.md");
  await press(at(".file-tree"));
  expect(rendered()).toBe(false);
  await open("a.html");
  expect(at(".rendered").getAttribute("data-rendering")).toBe("html");
  await open("b.md");
  expect(rendered()).toBe(false);
  state = closeFile(state, "C:\\p\\b.md");
  await draw();
  await open("b.md");
  expect(rendered()).toBe(true);
});

test("a jump to a line and a search open the source", async () => {
  await open("a.md", { line: 2 });
  expect(rendered()).toBe(false);
  await press(at(".file-tree"));
  expect(rendered()).toBe(true);
  await open("a.md", { line: 2 });
  expect(rendered()).toBe(false);
  await press(at(".file-tree"));
  await act(async () => { host.querySelector<HTMLElement>("[title^='Find in file']")!.click(); });
  expect(rendered()).toBe(false);
  expect(host.querySelector("input[aria-label='Find in file']")).not.toBeNull();
});

test("a view that fails can show the source, and links open files", async () => {
  await open("a.md");
  await act(async () => { host.querySelector<HTMLElement>(".link")!.click(); });
  expect(state.files.map(f => f.path)).toEqual(["C:\\p\\a.md", "C:\\p\\other.md"]);
  await act(async () => { host.querySelector<HTMLElement>(".wrong")!.click(); });
  await open("a.md");
  expect(rendered()).toBe(false);
});

test("an SVG has a text now and can still be sketched on", async () => {
  await open("a.svg");
  expect(at(".rendered").getAttribute("data-text")).toBe("one\ntwo");
  await act(async () => { host.querySelector<HTMLElement>("[title='Sketch on this image']")!.click(); });
  expect(onSketchImage).toHaveBeenCalledWith("C:\\p\\a.svg");
});

test("a page opens in the browser, and a failure is told", async () => {
  await open("a.ts");
  expect(titles()).not.toContain("Open in browser");
  await open("a.html");
  const button = host.querySelector<HTMLElement>("[aria-label='Open in browser']")!;
  await act(async () => { button.click(); });
  expect(invoke).toHaveBeenCalledWith("open_in_browser", { path: "C:\\p\\a.html" });
  vi.mocked(invoke).mockImplementation(async () => { throw "The browser did not start"; });
  await act(async () => { button.click(); });
  expect(host.querySelector("[role=alert]")!.textContent).toBe("The browser did not start");
});
