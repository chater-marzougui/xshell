// The rendered view of a file. The file may come from a repository nobody has read, and this page
// can call the Tauri API: what is put in the page goes through lib/safeHtml, an SVG is only ever a
// picture, and a web page gets a frame that may do nothing.

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { parseCsv } from "../lib/csv";
import { parseDrawing } from "../lib/drawing";
import { hasSource, resolveAddress, type Rendering } from "../lib/fileViews";
import { inMermaidTurn } from "../lib/mermaidQueue";
import { parseNotebook, type Output } from "../lib/notebook";
import { cleanHtml, cleanSvg, codeHtml, markdownHtml } from "../lib/safeHtml";
import { stripFrontmatter } from "../markdown";

interface Props {
  path: string;
  text: string | null;  // null for files without a source
  version: string;
  unsaved?: boolean;    // `text` is not on disk yet
  rendering: Rendering;
  root: string;
  theme?: "dark" | "light";
  onOpen?: (path: string) => void;
  onShowSource?: () => void;
}
type Place = Pick<Props, "path" | "root" | "theme">;

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const svgAddress = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const readImage = (path: string) => invoke<string>("read_image_base64", { path });

let drawn = 0;

async function draw(text: string, light: boolean): Promise<string> {
  const { default: mermaid } = await import("mermaid");
  const before = mermaid.mermaidAPI.getSiteConfig();
  // Mermaid measures text in the page.
  const holder = document.body.appendChild(document.createElement("div"));
  holder.style.cssText = "position: fixed; left: -99999px; top: -99999px;";
  try {
    mermaid.initialize({
      startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, htmlLabels: false,
      theme: light ? "default" : "dark", fontFamily: "system-ui, sans-serif",
      // What a drawing can't change by itself: the usual ones, and what would put its CSS or HTML in the page.
      secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "htmlLabels", "themeCSS"],
    });
    const svg = cleanSvg((await mermaid.render(`rendered-drawing-${drawn++}`, text, holder)).svg);
    if (!svg) throw new Error("Nothing was drawn");
    return svgAddress(svg);
  } finally {
    holder.remove();
    mermaid.initialize(before);
  }
}

// The last drawings, by theme and text: a document is rendered again at every change.
interface Drawing { result: Promise<string>; src?: string; waiting: number }
const drawings = new Map<string, Drawing>();
const MAX_DRAWINGS = 50;

// Skipped when everybody who asked has gone before its turn.
function drawMermaid(text: string, theme: Props["theme"], signal: AbortSignal): Drawing {
  const light = theme === "light", key = `${light} ${text}`;
  let drawing = drawings.get(key);
  if (!drawing) {
    const made: Drawing = drawing = { waiting: 0, result: inMermaidTurn(async () => {
      if (made.waiting > 0) return (made.src = await draw(text, light));
      if (drawings.get(key) === made) drawings.delete(key);
      throw new Error("Not needed any more");
    }) };
    made.result.catch(() => {});
  }
  // Last in the map is used last.
  drawings.delete(key);
  drawings.set(key, drawing);
  if (drawings.size > MAX_DRAWINGS) drawings.delete(drawings.keys().next().value!);
  const wanted = drawing;
  wanted.waiting++;
  signal.addEventListener("abort", () => { wanted.waiting--; }, { once: true });
  return wanted;
}

// Holds the reader's place while content gets its height, until the user moves.
interface Hold { keep: () => void; until: (ready: Promise<unknown>) => void }
const holds = new WeakMap<Element, Hold>();
const MOVES = ["wheel", "pointerdown", "touchstart", "keydown"];

function holdScroll(scroller: Element | null): Hold | undefined {
  if (!scroller) return;
  const held = holds.get(scroller);
  if (held || !scroller.scrollTop) return held;
  const top = scroller.scrollTop, area = scroller.closest(".file-body") ?? scroller;
  let left = 0;
  const end = () => { if (holds.get(scroller) === hold) holds.delete(scroller); for (const type of MOVES) area.removeEventListener(type, end, true); };
  const keep = () => { if (holds.get(scroller) === hold) scroller.scrollTop = top; };
  const until = (ready: Promise<unknown>) => { left++; ready.catch(() => {}).then(() => { keep(); if (--left === 0) end(); }); };
  const hold: Hold = { keep, until };
  holds.set(scroller, hold);
  for (const type of MOVES) area.addEventListener(type, end, { capture: true, passive: true });
  until(Promise.resolve());
  return hold;
}

const settled = (img: HTMLImageElement) => new Promise<void>(resolve => {
  if (img.complete) { resolve(); return; }
  for (const type of ["load", "error"]) img.addEventListener(type, () => resolve(), { once: true });
});

// `html` must be clean. It is shown at once; its pictures and drawings follow, each when it is ready.
function Html({ html, path, root, theme }: { html: string } & Place) {
  const ref = useRef<HTMLDivElement>(null);
  const pictures = useRef(new Map<string, string>());
  useEffect(() => {
    const ended = new AbortController();
    const el = ref.current!;
    // Nothing in a template loads.
    const { content } = Object.assign(document.createElement("template"), { innerHTML: html });
    const hold = holdScroll(el.closest(".file-rendered"));
    // `ready` changes the document; what it returns is a picture that still has to get its height.
    const fill = <T,>(work: Promise<T>, ready: (value: T) => HTMLImageElement, failed: () => void) => {
      const filled = work.then(value => {
        if (ended.signal.aborted) return;
        const img = ready(value);
        hold?.keep();
        return settled(img);
      }, () => { if (!ended.signal.aborted) failed(); });
      hold?.until(filled);
    };

    const reading = new Map<string, Promise<string>>();
    for (const img of content.querySelectorAll("img")) {
      const file = resolveAddress(img.getAttribute("src") ?? "", path, root);
      if (!file) continue;
      // Until it is read again, the picture that was there.
      const last = pictures.current.get(file);
      if (last) img.src = last; else img.removeAttribute("src");
      if (!reading.has(file)) reading.set(file, readImage(file));
      fill(reading.get(file)!, src => {
        pictures.current.set(file, src);
        if (img.getAttribute("src") !== src) img.src = src;
        return img;
      }, () => { pictures.current.delete(file); img.removeAttribute("src"); });
    }
    for (const code of content.querySelectorAll("pre > code.language-mermaid")) {
      const block = code.parentElement!;
      const place = (src: string) => { const img = Object.assign(document.createElement("img"), { src, alt: "Drawing" }); block.replaceWith(img); return img; };
      const drawing = drawMermaid(code.textContent!, theme, ended.signal);
      if (drawing.src) place(drawing.src);
      else fill(drawing.result, place, () => block.before(Object.assign(document.createElement("p"), { className: "rendered-problem", textContent: "This drawing can't be shown." })));
    }
    const images = [...content.querySelectorAll("img")];
    el.replaceChildren(content);
    hold?.keep();
    if (hold) for (const img of images) if (img.hasAttribute("src")) hold.until(settled(img));
    return () => ended.abort();
  }, [html, path, root, theme]);
  return <div ref={ref} />;
}

function Markdown({ text, ...place }: { text: string } & Place) {
  const html = useMemo(() => markdownHtml(stripFrontmatter(text)), [text]);
  return <Html html={html} {...place} />;
}

function Code({ code, language, ...place }: { code: string; language: string } & Place) {
  const html = useMemo(() => cleanHtml(codeHtml(code, language)), [code, language]);
  return <Html html={html} {...place} />;
}

function HtmlOutput({ output, ...place }: { output: Extract<Output, { kind: "html" }> } & Place) {
  const html = useMemo(() => cleanHtml(output.html), [output.html]);
  const empty = useMemo(() => {
    const { content } = Object.assign(document.createElement("template"), { innerHTML: html });
    return !content.textContent!.trim() && !content.querySelector("img");
  }, [html]);
  return empty ? <pre>{output.text}</pre> : <Html html={html} {...place} />;
}

function NotebookOutput({ output, ...place }: { output: Output } & Place) {
  switch (output.kind) {
    case "image": return <img src={output.src} alt="Output" />;
    case "html": return <HtmlOutput output={output} {...place} />;
    case "markdown": return <Markdown text={output.text} {...place} />;
    default: return <pre className={output.kind === "error" ? "notebook-error" : undefined}>{output.text}</pre>;
  }
}

function NotebookView({ text, problem, ...place }: { text: string; problem: (what: string) => ReactNode } & Place) {
  const book = useMemo(() => { try { return parseNotebook(text); } catch { return null; } }, [text]);
  if (!book) return problem("notebook");
  return book.cells.map((cell, i) => (
    <div className="notebook-cell" key={i}>
      <span className="notebook-count">{cell.kind === "code" && `[${cell.count ?? " "}]`}</span>
      <div className="notebook-body">
        {cell.kind === "markdown" ? <Markdown text={cell.source} {...place} /> : <Code code={cell.source} language={cell.kind === "code" ? book.language : ""} {...place} />}
        {cell.outputs.map((output, n) => <NotebookOutput key={n} output={output} {...place} />)}
      </div>
    </div>
  ));
}

function CsvView({ text, path }: { text: string; path: string }) {
  const table = useMemo(() => parseCsv(text, path), [text, path]);
  if (table.header.length === 0) return <div className="file-notice">This file is empty.</div>;
  return (
    <>
      {table.total > table.rows.length && <div className="file-notice">Showing the first {table.rows.length} of {table.total} rows.</div>}
      <table className="csv-table">
        <thead><tr>{table.header.map((cell, i) => <th key={i} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, i) => <tr key={i}>{row.map((cell, n) => <td key={n}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </>
  );
}

// Shows what `load` gives, and keeps it while the next version loads.
function useLoaded(load: (signal: AbortSignal) => Promise<string>, deps: unknown[]) {
  const [state, setState] = useState<{ src: string | null; failed: boolean }>({ src: null, failed: false });
  useEffect(() => {
    const ended = new AbortController(), { signal } = ended;
    load(signal).then(src => { if (!signal.aborted) setState({ src, failed: false }); }, () => { if (!signal.aborted) setState({ src: null, failed: true }); });
    return () => ended.abort();
  }, deps);
  return { ...state, fail: () => setState({ src: null, failed: true }) };
}

function Picture({ load, deps, alt, what, problem }: { load: (signal: AbortSignal) => Promise<string>; deps: unknown[]; alt: string; what: string; problem: (what: string) => ReactNode }) {
  const { src, failed, fail } = useLoaded(load, deps);
  if (failed) return problem(what);
  return <div className="file-image">{src && <img src={src} alt={alt} onError={fail} />}</div>;
}

function WebPage({ path, root, version, unsaved, problem }: { path: string; root: string; version: string; unsaved?: boolean; problem: (what: string) => ReactNode }) {
  const { src, failed } = useLoaded(() => invoke<string>("allow_preview", { path, root }), [path, root, version]);
  if (failed) return problem("page");
  return (
    <div className="file-frame">
      <div className="file-frame-note">Scripts are off here.{unsaved && " Save to see your changes."}</div>
      {/* No token at all: with allow-scripts the page could call every command of the app. */}
      {src && <iframe sandbox="" title={baseName(path)} src={`${src}?v=${encodeURIComponent(version)}`} />}
    </div>
  );
}

function Pdf({ path, version, problem }: { path: string; version: string; problem: (what: string) => ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, made: string | null = null;
    invoke<ArrayBuffer>("read_file_bytes", { path }).then(data => {
      if (!alive) return;
      const bytes = new Uint8Array(data);
      // The frame has no sandbox, which the PDF viewer needs, so nothing else may get in.
      if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Not a PDF");
      made = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      setUrl(made);
      setFailed(false);
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [path, version]);
  if (failed) return problem("PDF");
  return <div className="file-frame">{url && <iframe title={baseName(path)} src={url} />}</div>;
}

export default function RenderedFile({ path, text, version, unsaved, rendering, root, theme, onOpen, onShowSource }: Props) {
  const problem = (what: string) => (
    <div className="file-notice">This {what} can't be shown.{hasSource(rendering) && <button className="btn" onClick={onShowSource}>Show source</button>}</div>
  );
  const place = { path, root, theme };
  const source = text ?? "";

  switch (rendering) {
    case "html": return <WebPage path={path} root={root} version={version} unsaved={unsaved} problem={problem} />;
    case "pdf": return <Pdf path={path} version={version} problem={problem} />;
    case "image": return <Picture load={() => readImage(path)} deps={[path, version]} alt={baseName(path)} what="image" problem={problem} />;
    case "svg": return <Picture load={async () => svgAddress(source)} deps={[source]} alt={baseName(path)} what="image" problem={problem} />;
    case "mermaid": return <Picture load={async signal => { const drawing = parseDrawing("mmd", source); return drawMermaid("mermaid" in drawing ? drawing.mermaid : "", theme, signal).result; }} deps={[source, theme]} alt={baseName(path)} what="drawing" problem={problem} />;
    case "csv": return <div className="file-rendered selectable"><CsvView text={source} path={path} /></div>;
  }

  // A link would replace the app itself.
  const follow = (e: ReactMouseEvent) => {
    const link = (e.target as HTMLElement).closest("a");
    if (!link || (e.type === "auxclick" && e.button !== 1)) return;
    e.preventDefault();
    const href = link.getAttribute("href") ?? "";
    if (/^(https?|mailto):/i.test(href)) { invoke("open_url", { url: href }).catch(() => {}); return; }
    if (href.startsWith("#")) {
      let name = href.slice(1);
      try { name = decodeURIComponent(name); } catch { /* a bare % */ }
      const names = [`user-content-${name}`, `user-content-${name.toLowerCase()}`];
      [...e.currentTarget.querySelectorAll("[id], [name]")].find(el => names.includes(el.id || el.getAttribute("name")!))?.scrollIntoView({ block: "start" });
      return;
    }
    const file = resolveAddress(href, path, root);
    if (file) onOpen?.(file);
  };
  return (
    <div className="file-markdown file-rendered md-content selectable" onClick={follow} onAuxClick={follow}>
      {rendering === "markdown" ? <Markdown text={source} {...place} /> : <NotebookView text={source} problem={problem} {...place} />}
    </div>
  );
}
