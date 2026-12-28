// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import CodeEditor, { type EditorApi, type EditorMemory } from "./CodeEditor";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let end = () => {};
afterEach(() => { end(); document.body.innerHTML = ""; });

type Props = ComponentProps<typeof CodeEditor>;
function mount(props: Partial<Props> = {}) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const api: { current: EditorApi | null } = { current: null }, memory = { current: null as EditorMemory | null };
  const all = { path: "C:\\p\\a.txt", value: "one\ntwo\nthree\nfour", onChange: vi.fn(), onSelect: vi.fn(), onReady: vi.fn(), api, memory, ...props };
  const show = (next: Partial<Props>) => act(() => root.render(<CodeEditor {...Object.assign(all, next)} />));
  show({});
  const view = () => EditorView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;
  end = () => act(() => root.unmount());
  return { ...all, api, memory, host, show, view, text: () => view().state.doc.toString(), line: () => view().state.doc.lineAt(view().state.selection.main.head).number };
}

test("typing reports the whole text; text from outside does not", () => {
  const e = mount();
  act(() => e.view().dispatch({ changes: { from: 0, insert: "x" } }));
  expect(e.onChange).toHaveBeenCalledExactlyOnceWith("xone\ntwo\nthree\nfour");
  e.show({ value: "new" });
  expect(e.text()).toBe("new");
  expect(e.onChange).toHaveBeenCalledTimes(1);
});

test("a new version keeps the cursor on its line", () => {
  const e = mount();
  const at = (n: number, column = 0) => act(() => e.view().dispatch({ selection: { anchor: e.view().state.doc.line(n).from + column } }));
  at(3, 2);
  e.show({ value: "one\ntwo changed\nthree\nfour" });
  expect(e.line()).toBe(3);
  e.show({ value: "zero\none\ntwo changed\nthree\nfour" });
  expect(e.view().state.doc.lineAt(e.view().state.selection.main.head).text).toBe("three");
  e.show({ value: "a\nb\nc\nd\ne" });
  expect(e.line()).toBe(4);
  e.show({ value: "a" });
  expect(e.line()).toBe(1);
});

test("undo takes back what was typed, never what another program wrote", () => {
  const e = mount({ value: "one\ntwo" });
  act(() => e.view().dispatch({ changes: { from: 0, insert: "x" } }));
  e.show({ value: "xone\ntwo\nby the agent" });
  act(() => { undo(e.view()); });
  expect(e.text()).toBe("one\ntwo\nby the agent");
  act(() => { undo(e.view()); });
  expect(e.text()).toBe("one\ntwo\nby the agent");
});

test("undo and the cursor are there again after another view, unless the text is another one", () => {
  const first = mount({ value: "one\ntwo" });
  act(() => first.view().dispatch({ changes: { from: 4, insert: "x" }, selection: { anchor: 5 } }));
  end();
  const again = mount({ value: "one\nxtwo", memory: first.memory });
  expect(again.line()).toBe(2);
  act(() => { undo(again.view()); });
  expect(again.text()).toBe("one\ntwo");
  end();
  const other = mount({ value: "other", memory: first.memory });
  act(() => { undo(other.view()); });
  expect(other.text()).toBe("other");
});

test("it starts at the line it is given, and jumps", () => {
  expect(mount({ place: { top: 3 } }).line()).toBe(3);
  end();
  const e = mount({ place: { top: 1, cursor: 3 } });
  expect(e.line()).toBe(3);
  e.show({ target: { line: 2, seq: 1 } });
  expect(e.line()).toBe(2);
  e.show({ target: { line: 99, seq: 2 } });
  expect(e.line()).toBe(4);
});

test("the selected lines, for the prompt", () => {
  const e = mount();
  act(() => e.view().dispatch({ selection: { anchor: 1, head: 6 } }));
  expect(e.onSelect).toHaveBeenLastCalledWith({ start: 1, end: 2 });
  // To the very start of a line does not include that line.
  act(() => e.view().dispatch({ selection: { anchor: 0, head: 4 } }));
  expect(e.onSelect).toHaveBeenLastCalledWith({ start: 1, end: 1 });
  act(() => e.view().dispatch({ selection: { anchor: 0 } }));
  expect(e.onSelect).toHaveBeenLastCalledWith(null);
});

test("Tab indents, find opens, and the languages come by themselves", async () => {
  const e = mount({ path: "C:\\p\\A.TS", value: "const a = 1;" });
  act(() => { e.host.querySelector(".cm-content")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); });
  expect(e.text()).toBe("  const a = 1;");
  act(() => e.api.current!.find());
  expect(e.host.querySelector(".cm-search input")).not.toBeNull();
  await vi.waitFor(() => expect(e.host.querySelector(".hljs-keyword")?.textContent).toBe("const"), 5000);
  expect(e.host.querySelector(".cm-content")!.getAttribute("aria-label")).toBe("A.TS");
});
