// @vitest-environment jsdom
// DOMPurify lets everything through in happy-dom.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import mermaid from "mermaid";
import indexHtml from "../../index.html?raw";
import type { Rendering } from "../lib/fileViews";
import { sketchFromMermaid } from "../lib/mermaidQueue";
import RenderedFile from "./RenderedFile";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), render: vi.fn(), mermaidAPI: { getSiteConfig: () => ({ theme: "before" }) } } }));
const convert = vi.hoisted(() => vi.fn());
vi.mock("@excalidraw/mermaid-to-excalidraw", () => ({ parseMermaidToExcalidraw: convert }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement, root: Root;
const answers: Record<string, (args: any) => unknown> = {};
const onOpen = vi.fn(), onShowSource = vi.fn();
const show = (path: string, rendering: Rendering, text: string | null, version = "1") =>
  act(async () => root.render(<RenderedFile path={path} text={text} version={version} rendering={rendering} root={"C:\\p"} onOpen={onOpen} onShowSource={onShowSource} />));
const calls = (command: string) => vi.mocked(invoke).mock.calls.filter(c => c[0] === command).map(c => c[1]);
const click = (selector: string) => act(async () => { host.querySelector<HTMLElement>(selector)!.click(); });
const later = () => { let done!: (value: any) => void; const promise = new Promise<any>(resolve => { done = resolve; }); return { promise, done }; };
const SVG = { svg: '<svg viewBox="0 0 10 20"><text>Hi</text></svg>', diagramType: "x" };
const bytes = (text: string) => new TextEncoder().encode(text).buffer;

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(answers)) delete answers[key];
  vi.mocked(invoke).mockImplementation(async (command, args) => { if (!answers[command]) throw new Error(command); return answers[command](args) as never; });
  vi.mocked(mermaid.render).mockResolvedValue({ svg: '<svg viewBox="0 0 10 20"><script>1</script><text>Hi</text></svg>', diagramType: "x" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

test("Markdown is cleaned, and its pictures come from the project", async () => {
  answers.read_image_base64 = ({ path }) => { if (path.endsWith("gone.png")) throw new Error("gone"); return "data:image/png;base64,AAAA"; };
  await show("C:\\p\\docs\\a.md", "markdown", "---\ntitle: x\n---\n# Hi\n<script>1</script>\n\n![a](../b%20c.png) ![web](https://a.b/c.png) ![gone](gone.png)");
  expect(host.querySelector("h1")!.textContent).toBe("Hi");
  expect(host.textContent).not.toContain("title: x");
  expect(host.querySelector("script")).toBeNull();
  expect(calls("read_image_base64")).toEqual([{ path: "C:\\p\\b c.png" }, { path: "C:\\p\\docs\\gone.png" }]);
  expect([...host.querySelectorAll("img")].map(i => i.getAttribute("src"))).toEqual(["data:image/png;base64,AAAA", "https://a.b/c.png", null]);
});

test("links go to the browser, the viewer or a heading, never away from the app", async () => {
  answers.open_url = () => null;
  await show("C:\\p\\a.md", "markdown", "[web](https://a.b) [file](docs/b.md#x) [part](#été) [mail](mailto:a@b.c)\n\n# Été");
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = function () { scrolled.push(this.textContent!); };
  const press = async (n: number, type = "click", init = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    await act(async () => { host.querySelectorAll("a")[n].dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
  };
  await press(0);
  expect(calls("open_url")).toEqual([{ url: "https://a.b" }]);
  await press(0, "auxclick", { button: 1 });
  expect(calls("open_url")).toHaveLength(2);
  await press(1);
  expect(onOpen).toHaveBeenCalledWith("C:\\p\\docs\\b.md");
  await press(2);
  expect(scrolled).toEqual(["Été"]);
  await press(3);
  expect(calls("open_url")[2]).toEqual({ url: "mailto:a@b.c" });
  expect(onOpen).toHaveBeenCalledTimes(1);
});

test("a change keeps the scroll position", async () => {
  await show("C:\\p\\a.md", "markdown", "# One");
  const scroller = host.querySelector(".file-rendered")!;
  scroller.scrollTop = 120;
  await show("C:\\p\\a.md", "markdown", "# Two", "2");
  expect(host.querySelector("h1")!.textContent).toBe("Two");
  expect(host.querySelector(".file-rendered")).toBe(scroller);
  expect(scroller.scrollTop).toBe(120);
});

test("drawings in Markdown are pictures, made in strict mode, and a wrong one shows its text", async () => {
  await show("C:\\p\\a.md", "markdown", "```mermaid\ngraph TD\n```");
  const src = host.querySelector("img")!.getAttribute("src")!;
  expect(src).toMatch(/^data:image\/svg\+xml/);
  expect(decodeURIComponent(src)).toContain("<text>Hi</text>");
  expect(decodeURIComponent(src)).not.toContain("script");
  expect(vi.mocked(mermaid.initialize).mock.calls[0][0]).toMatchObject({ securityLevel: "strict", startOnLoad: false, htmlLabels: false });
  expect(vi.mocked(mermaid.initialize).mock.lastCall![0]).toEqual({ theme: "before" });  // the sketches use the same Mermaid
  expect(host.querySelector("svg, pre")).toBeNull();

  vi.mocked(mermaid.render).mockRejectedValue(new Error("Parse error"));
  await show("C:\\p\\a.md", "markdown", "```mermaid\nwrong\n```", "2");
  expect(host.textContent).toContain("This drawing can't be shown.");
  expect(host.querySelector("code")!.textContent).toBe("wrong\n");
});

test("the text is there at once, and each picture and drawing when it is ready", async () => {
  const slow = later(), drawing = later();
  answers.read_image_base64 = ({ path }) => (path.endsWith("slow.png") ? slow.promise : "data:image/png;base64,FAST");
  vi.mocked(mermaid.render).mockReturnValue(drawing.promise);
  await show("C:\\p\\a.md", "markdown", "# Hi\n\n![](slow.png) ![](fast.png)\n\n```mermaid\ngraph at once\n```");
  const sources = () => [...host.querySelectorAll("img")].map(i => i.getAttribute("src")?.slice(0, 27) ?? null);
  expect(host.querySelector("h1")).not.toBeNull();
  expect(sources()).toEqual([null, "data:image/png;base64,FAST"]);
  await act(async () => drawing.done(SVG));
  expect(sources()).toEqual([null, "data:image/png;base64,FAST", "data:image/svg+xml;charset="]);
  await act(async () => slow.done("data:image/png;base64,SLOW"));
  expect(sources()[0]).toBe("data:image/png;base64,SLOW");
});

test("a change keeps the pictures while they load again, and the scroll position until the user scrolls", async () => {
  answers.read_image_base64 = () => "data:image/png;base64,ONE";
  await show("C:\\p\\a.md", "markdown", "![](a.png)\n\none");
  const scroller = host.querySelector(".file-rendered")!;
  const src = () => host.querySelector("img")!.getAttribute("src");
  for (const scrolls of [false, true]) {
    const next = later();
    answers.read_image_base64 = () => next.promise;
    scroller.scrollTop = 120;
    await show("C:\\p\\a.md", "markdown", `![](a.png)\n\nchanged ${scrolls}`, String(scrolls));
    expect(host.textContent).toContain(`changed ${scrolls}`);
    expect(src()).toBe("data:image/png;base64,ONE");
    scroller.scrollTop = 40;  // as the browser does when the page gets shorter
    if (scrolls) scroller.dispatchEvent(new Event("wheel", { bubbles: true }));
    await act(async () => next.done("data:image/png;base64,ONE"));
    expect(scroller.scrollTop).toBe(scrolls ? 40 : 120);
  }
});

test("a drawing is made once, and not at all when nobody waits for it any more", async () => {
  const first = later();
  vi.mocked(mermaid.render).mockReturnValueOnce(first.promise);
  const drawn = () => vi.mocked(mermaid.render).mock.calls.map(c => c[1].trim());
  const page = (...texts: string[]) => texts.map(t => `\`\`\`mermaid\n${t}\n\`\`\``).join("\n\n");
  await show("C:\\p\\a.md", "markdown", page("busy", "outdated", "kept"));
  await show("C:\\p\\a.md", "markdown", page("kept", "newer", "newer"), "2");
  await act(async () => first.done(SVG));
  await vi.waitFor(() => expect(host.querySelectorAll("img")).toHaveLength(3));
  expect(drawn()).toEqual(["busy", "kept", "newer"]);
  await show("C:\\p\\a.md", "markdown", "# More\n\n" + page("kept"), "3");
  expect(host.querySelectorAll("img")).toHaveLength(1);
  expect(drawn()).toHaveLength(3);
});

test("a sketch waits for a drawing, and finds the configuration it left", async () => {
  const drawing = later(), order: string[] = [];
  vi.mocked(mermaid.render).mockReturnValueOnce(drawing.promise);
  vi.mocked(mermaid.initialize).mockImplementation(c => { order.push(c.theme === "before" as never ? "restored" : "set"); });
  convert.mockImplementation(async () => { order.push("sketch"); return { elements: [] }; });
  await show("C:\\p\\b.mmd", "mermaid", "graph with a sketch");
  const sketch = sketchFromMermaid("graph TD");
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(order).toEqual(["set"]);
  await act(async () => { drawing.done(SVG); await sketch; });
  expect(order).toEqual(["set", "restored", "sketch"]);
  expect(convert).toHaveBeenCalledWith("graph TD", { themeVariables: { fontSize: "25px" } });
  vi.mocked(mermaid.initialize).mockReset();
});

test("a Mermaid file, and the way out of a wrong one", async () => {
  await show("C:\\p\\a.mmd", "mermaid", "graph LR");
  expect(vi.mocked(mermaid.render).mock.calls[0][1]).toBe("graph LR");
  expect(host.querySelector("img")!.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
  vi.mocked(mermaid.render).mockRejectedValue(new Error("Parse error"));
  await show("C:\\p\\a.mmd", "mermaid", "wrong again", "2");
  expect(host.textContent).toContain("This drawing can't be shown.");
  await click(".file-notice button");
  expect(onShowSource).toHaveBeenCalledTimes(1);
});

test("an SVG is only ever a picture", async () => {
  await show("C:\\p\\a.svg", "svg", '<svg onload="alert(1)"><title>é#</title></svg>');
  expect(host.querySelector("svg")).toBeNull();
  expect(decodeURIComponent(host.querySelector("img")!.getAttribute("src")!)).toBe('data:image/svg+xml;charset=utf-8,<svg onload="alert(1)"><title>é#</title></svg>');
  act(() => { host.querySelector("img")!.dispatchEvent(new Event("error")); });
  expect(host.querySelector(".file-notice button")!.textContent).toBe("Show source");
});

test("a table says when there are more rows", async () => {
  await show("C:\\p\\a.csv", "csv", "a;b\n1;<b>");
  expect([...host.querySelectorAll("th, td")].map(c => c.textContent)).toEqual(["a", "b", "1", "<b>"]);
  expect(host.textContent).not.toContain("first");
  await show("C:\\p\\a.csv", "csv", "a\n" + "1\n".repeat(2001), "2");
  expect(host.querySelectorAll("tbody tr")).toHaveLength(2000);
  expect(host.textContent).toContain("Showing the first 2000 of 2001 rows.");
});

test("a notebook", async () => {
  await show("C:\\p\\a.ipynb", "notebook", JSON.stringify({ cells: [
    { cell_type: "markdown", source: "# Title" },
    { cell_type: "code", execution_count: 2, source: "def f(): pass", outputs: [
      { output_type: "stream", text: "<i>out</i>" },
      { output_type: "display_data", data: { "image/png": "AAAA" } },
      { output_type: "execute_result", data: { "text/html": '<table onclick="x()"><tr><td>7</td></tr></table><script>1</script><style>*{}</style>' } },
      { output_type: "execute_result", data: { "text/html": "<script>plot()</script><div></div>", "text/plain": "<Plot>" } },
      { output_type: "error", ename: "E", evalue: "bad", traceback: [] },
    ] },
  ] }));
  expect(host.querySelector("h1")!.textContent).toBe("Title");
  expect(host.querySelector(".hljs-keyword")!.textContent).toBe("def");
  expect(host.textContent).toContain("<i>out</i>");
  expect(host.querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  expect(host.querySelector("table")!.hasAttribute("onclick")).toBe(false);
  expect(host.querySelector("script, style")).toBeNull();
  expect(host.textContent).toContain("<Plot>");
  expect(host.querySelector(".notebook-error")!.textContent).toBe("E: bad");
  await show("C:\\p\\a.ipynb", "notebook", "{", "2");
  expect(host.textContent).toContain("This notebook can't be shown.");
  expect(host.querySelector(".file-notice button")).not.toBeNull();
});

test("a page is shown in a frame that may do nothing", async () => {
  answers.allow_preview = () => "http://xpreview.localhost/t/a.html";
  await show("C:\\p\\a.html", "html", "<p>");
  const frame = host.querySelector("iframe")!;
  expect(calls("allow_preview")).toEqual([{ path: "C:\\p\\a.html", root: "C:\\p" }]);
  expect(frame.getAttribute("sandbox")).toBe("");
  expect(frame.getAttribute("src")).toBe("http://xpreview.localhost/t/a.html?v=1");
  expect(frame.title).toBe("a.html");
  expect(host.textContent).toContain("Scripts are off here.");
  await show("C:\\p\\a.html", "html", "<b>", "2");
  expect(host.querySelector("iframe")).toBe(frame);
  expect(frame.getAttribute("src")).toBe("http://xpreview.localhost/t/a.html?v=2");
  expect(host.textContent).not.toContain("Save to see your changes.");
  await act(async () => root.render(<RenderedFile path={"C:\\p\\a.html"} text="<i>" version="2" unsaved rendering="html" root={"C:\\p"} />));
  expect(host.textContent).toContain("Save to see your changes.");
});

test("only a real PDF goes to the PDF viewer, and its copy is let go", async () => {
  const made: Blob[] = [], released: string[] = [];
  URL.createObjectURL = (blob: Blob) => `blob:${made.push(blob)}`;
  URL.revokeObjectURL = url => { released.push(url); };
  answers.read_file_bytes = () => bytes("%PDF-1.7 x");
  await show("C:\\p\\a.pdf", "pdf", null);
  expect(host.querySelector("iframe")!.getAttribute("src")).toBe("blob:1");
  expect(host.querySelector("iframe")!.hasAttribute("sandbox")).toBe(false);
  expect(made[0].type).toBe("application/pdf");
  await show("C:\\p\\a.pdf", "pdf", null, "2");
  expect(released).toEqual(["blob:1"]);
  answers.read_file_bytes = () => bytes("<script>alert(1)</script>");
  await show("C:\\p\\a.pdf", "pdf", null, "3");
  expect(made).toHaveLength(2);
  expect(released).toEqual(["blob:1", "blob:2"]);
  expect(host.querySelector("iframe")).toBeNull();
  expect(host.textContent).toContain("This PDF can't be shown.");
  expect(host.querySelector(".file-notice button")).toBeNull();
});

// Tauri lets a page in any frame that runs script call the app's commands.
test("no frame of the app can go to the web", () => {
  const policy = new DOMParser().parseFromString(indexHtml, "text/html").querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute("content")!;
  expect(policy).toBe("frame-src blob: http://xpreview.localhost xpreview: chrome-extension:");
});

test("a hold that ended does not end a newer one", async () => {
  await show("C:\\p\\a.md", "markdown", "one");
  const scroller = host.querySelector(".file-rendered")!;
  const [first, second] = [later(), later()];
  answers.read_image_base64 = ({ path }: any) => path.endsWith("1.png") ? first.promise : second.promise;
  scroller.scrollTop = 100;
  await show("C:\\p\\a.md", "markdown", "![](1.png)", "2");
  await act(async () => { scroller.dispatchEvent(new Event("wheel", { bubbles: true })); });
  scroller.scrollTop = 200;
  await show("C:\\p\\a.md", "markdown", "![](2.png)", "3");
  await act(async () => { first.done("data:image/png;base64,AA=="); });
  scroller.scrollTop = 40; // as the browser does when the page gets shorter
  await act(async () => { second.done("data:image/png;base64,AA=="); });
  expect(scroller.scrollTop).toBe(200);
});
