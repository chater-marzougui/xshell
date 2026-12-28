import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown, ArrowUp, BookOpen, Code, FileDiff, FolderOpen, Globe, MessageSquarePlus, Pencil, PencilOff, PencilRuler, Search, X } from "lucide-react";
import { DiffReview } from "./DiffReview";
import { EditBar } from "./EditBar";
import { EditorButton } from "./OpenInEditor";
import type { EditorApi, EditorMemory } from "./CodeEditor";
import { baseName } from "../lib/closing";
import { getDraft, subscribe, unsaved } from "../lib/drafts";
import { diskOf, isDirty, keepMine, saveDraft, seeDisk, startEdit, stopEdit, takeTheirs, typed, type TextView } from "../lib/fileEdit";
import { firstVisibleLine, joinRepo } from "../lib/editors";
import { fileIconUrl } from "../lib/fileIcons";
import { hasSource, renderingFor, startsRendered } from "../lib/fileViews";
import { findInText, type TextMatch } from "../lib/findInText";
import { codeChunks, highlightLines, langForPath } from "../lib/highlight";
import { closeFile, fileKey, openFile, type OpenFiles } from "../lib/openFiles";
import { matches, useShortcuts, withKeys, type ShortcutId } from "../lib/shortcuts";
import { isImagePath, sketchName } from "../lib/sketch";

// Large, and most sessions never draw.
const SketchPad = lazy(() => import("./SketchPad"));
const RenderedFile = lazy(() => import("./RenderedFile"));
const CodeEditor = lazy(() => import("./CodeEditor"));

type FileView =
  | TextView
  | { kind: "image"; version: string }
  | { kind: "document" | "binary" | "tooLarge"; size: number; version: string }
  | { kind: "unchanged" | "missing" };
type Shown = Exclude<FileView, { kind: "unchanged" | "missing" }>;

const REFRESH_MS = 1500;
const LINE_HEIGHT = 18; // keep in sync with .code-line

const formatSize = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// Loads a file and keeps it current: agents rewrite files while they are open. Its draft is told
// what is on disk each time, also after a save.
function useFileView(tab: string, path: string, visible: boolean, saving: boolean) {
  const [view, setView] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<Shown | null>(null);
  const turns = useRef({ asked: 0, answered: 0 });
  useEffect(() => {
    // What is read during a save may be from before or after it.
    if (!visible || saving) return;
    let alive = true;
    const load = () => {
      const turn = ++turns.current.asked, before = last.current;
      // An answer that a later one overtook is old.
      const current = () => alive && !getDraft(tab, path)?.saving && turn > turns.current.answered && !!(turns.current.answered = turn);
      invoke<FileView>("view_file", { path, known: before?.version ?? null })
        .then(v => {
          if (!current()) return;
          if (v.kind === "missing") { setError("It is not there any more."); last.current = null; seeDisk(tab, path, { missing: true }); return; }
          setError(null);
          const now = v.kind === "unchanged" ? before! : v as Shown;
          if (now !== before) { last.current = now; setView(now); }
          if (getDraft(tab, path)) seeDisk(tab, path, now.kind === "text" ? diskOf(now) : { version: now.version, text: null });
        })
        .catch(e => { if (current()) { setError(String(e)); last.current = null; } });
    };
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => { alive = false; window.clearInterval(id); };
  }, [tab, path, visible, saving]);
  return { view, error };
}

// Off-screen chunks are skipped by the browser (content-visibility), which keeps long files
// light while selection and copy still work across the whole text.
const CodeChunk = memo(function CodeChunk({ html, lines }: { html: string; lines: number }) {
  return <div className="code-chunk" style={{ containIntrinsicHeight: `auto ${lines * LINE_HEIGHT}px` }} dangerouslySetInnerHTML={{ __html: html }} />;
});

function rangeFor(root: HTMLElement, match: TextMatch): Range | null {
  const line = root.querySelector(`[data-n="${match.line + 1}"]`);
  if (!line) return null;
  const range = document.createRange();
  const nodes = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let offset = 0, started = false;
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const length = node.textContent!.length;
    if (!started && match.start < offset + length) { range.setStart(node, match.start - offset); started = true; }
    if (started && match.end <= offset + length) { range.setEnd(node, match.end - offset); return range; }
    offset += length;
  }
  return null;
}

// Marks matches without touching the DOM. Where the API is missing, only the current line is marked.
function paintMatches(root: HTMLElement, matches: TextMatch[], current: number) {
  if (!("highlights" in CSS)) return;
  const all = matches.map(m => rangeFor(root, m)).filter((r): r is Range => !!r);
  CSS.highlights.set("file-find", new Highlight(...all));
  const active = matches[current] && rangeFor(root, matches[current]);
  CSS.highlights.set("file-find-current", active ? new Highlight(active) : new Highlight());
}
function clearMatches() {
  if (!("highlights" in CSS)) return;
  CSS.highlights.delete("file-find");
  CSS.highlights.delete("file-find-current");
}

function CodeView({ path, text, line, target, findOpen, onCloseFind }: { path: string; text: string; line?: number; target?: OpenFiles["target"]; findOpen: boolean; onCloseFind: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState(0);
  const [marked, setMarked] = useState<number | null>(null);

  const lines = useMemo(() => text.split(/\r\n?|\n/), [text]);
  const chunks = useMemo(() => codeChunks(highlightLines(text, langForPath(path))), [text, path]);
  const matches = useMemo(() => (findOpen ? findInText(lines, query) : []), [lines, query, findOpen]);

  const scrollToLine = (n: number) => rootRef.current?.querySelector(`[data-n="${n}"]`)?.scrollIntoView({ block: "center", inline: "nearest" });

  // Back from the editor: the same place.
  const back = useRef(line);
  // Depends on the jump, not on `text`: a refresh must not pull the reader back.
  useEffect(() => {
    if (back.current !== undefined) {
      rootRef.current?.querySelector(`[data-n="${back.current}"]`)?.scrollIntoView({ block: "start", inline: "nearest" });
      back.current = undefined;
      return;
    }
    if (!target) return;
    setMarked(target.line);
    scrollToLine(target.line);
  }, [target?.seq]);

  useEffect(() => { setCurrent(0); }, [query]);
  useEffect(() => {
    if (!findOpen || !rootRef.current) { clearMatches(); return; }
    paintMatches(rootRef.current, matches, current);
    return clearMatches;
  }, [matches, current, findOpen, chunks]);
  useEffect(() => {
    if (matches[current]) scrollToLine(matches[current].line + 1);
  }, [current, query, findOpen]);

  const step = (delta: number) => { if (matches.length) setCurrent(c => (c + delta + matches.length) % matches.length); };
  const markedLine = findOpen && matches[current] ? matches[current].line + 1 : marked;

  return (
    <>
      {findOpen && (
        <div className="file-find">
          <Search size={12} />
          <input autoFocus value={query} placeholder="Find in file" spellCheck={false} aria-label="Find in file"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
              if (e.key === "Escape") { e.stopPropagation(); onCloseFind(); }
            }} />
          <span className="file-find-count">{query && (matches.length ? `${current + 1} of ${matches.length}` : "No matches")}</span>
          <button onClick={() => step(-1)} disabled={!matches.length} aria-label="Previous match"><ArrowUp size={12} /></button>
          <button onClick={() => step(1)} disabled={!matches.length} aria-label="Next match"><ArrowDown size={12} /></button>
          <button onClick={onCloseFind} aria-label="Close find"><X size={12} /></button>
        </div>
      )}
      <div className="code-view selectable" ref={rootRef} style={{ "--gutter": `${String(lines.length).length}ch` } as React.CSSProperties}>
        {markedLine !== null && <style>{`.code-view .code-line[data-n="${markedLine}"] { background: var(--bg-active); }`}</style>}
        <div className="code-lines">{chunks.map((c, i) => <CodeChunk key={i} {...c} />)}</div>
      </div>
    </>
  );
}

export type LineSpan = { start: number; end: number };

const lineOf = (node: Node): HTMLElement | null => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(".code-line") ?? null;

// Lines covered by the selection inside `root`.
function selectedLines(root: HTMLElement): LineSpan | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const rows = [lineOf(range.startContainer), lineOf(range.endContainer)];
  if (!rows[0] || !rows[1]) return null;
  const [start, end] = rows.map(r => Number(r!.dataset.n));
  // Selecting to the very start of a line does not include that line.
  const before = document.createRange();
  before.setStart(rows[1], 0);
  before.setEnd(range.endContainer, range.endOffset);
  return { start, end: end > start && before.toString() === "" ? end - 1 : end };
}

interface Props {
  // The terminal tab the drafts belong to.
  tabId: string;
  // Folder of the terminal, and the repository it is in (diff paths are relative to that).
  repoRoot: string;
  onGitChanged: () => void;
  onAddToPrompt: (path: string, lines: LineSpan | null) => void;
  // Puts files at the prompt the way a drop does: agents attach images.
  onAddFiles: (paths: string[]) => void;
  onSketchImage: (path: string) => void;
  onSketchDrawing: (kind: string, content: string) => void;
  onAsk?: (text: string) => void;
  theme: "dark" | "light";
  state: OpenFiles;
  onChange: (update: (prev: OpenFiles) => OpenFiles) => void;
  onRenamed: (from: string, to: string) => void;
  rootPath: string;
  visible: boolean;
}

export function FileViewer({ tabId, state, onChange, onRenamed, rootPath, repoRoot, visible, theme, onGitChanged, onAddToPrompt, onAddFiles, onSketchImage, onSketchDrawing, onAsk }: Props) {
  const active = state.files.find(f => fileKey(f) === state.active) ?? state.files[0];
  // The view picked for each open file.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const pick = (path: string, rendered: boolean) => setPicked(p => ({ ...p, [path]: rendered }));
  useEffect(() => { if (state.target) pick(active.path, false); }, [state.target?.seq]);
  useEffect(() => {
    setPicked(p => {
      const open = Object.entries(p).filter(([path]) => state.files.some(f => f.path === path && !f.diff));
      return open.length === Object.keys(p).length ? p : Object.fromEntries(open);
    });
    for (const path of memories.current.keys()) if (!state.files.some(f => f.path === path && !f.diff)) memories.current.delete(path);
  }, [state.files]);
  const memories = useRef(new Map<string, { current: EditorMemory | null }>());
  const memoryOf = (path: string) => {
    if (!memories.current.has(path)) memories.current.set(path, { current: null });
    return memories.current.get(path)!;
  };
  const dirty = useSyncExternalStore(subscribe, () => unsaved(tabId).map(u => u.path).join("\n")).split("\n");
  const inRepo = ({ path, repo = repoRoot }: { path: string; repo?: string }) => joinRepo(repo, path);
  return (
    <>
      <div className="file-tabs" role="tablist">
        {state.files.map(f => (
          <div key={fileKey(f)} role="tab" aria-selected={f === active} title={f.diff ? `Changes in ${f.path}` : f.sketch ? "Sketch" : f.path}
            className={`file-tab ${f === active ? "active" : ""} ${f.preview ? "preview" : ""} ${dirty.includes(fileKey(f)) ? "unsaved" : ""}`}
            onClick={() => onChange(s => openFile(s, f.path, { diff: f.diff, repo: f.repo }))}
            onDoubleClick={() => onChange(s => openFile(s, f.path, { keep: true, diff: f.diff, repo: f.repo }))}
            onAuxClick={e => { if (e.button === 1) onChange(s => closeFile(s, fileKey(f))); }}>
            {f.sketch ? <PencilRuler size={13} /> : f.diff ? <FileDiff size={14} /> : <img src={fileIconUrl(baseName(f.path))} alt="" draggable={false} />}
            <span>{f.sketch ? sketchName(f.path) : baseName(f.path)}</span>
            <button aria-label={`Close ${baseName(f.path)}${dirty.includes(fileKey(f)) ? ", unsaved changes" : ""}`} onClick={e => { e.stopPropagation(); onChange(s => closeFile(s, fileKey(f))); }}><X size={11} /></button>
          </div>
        ))}
      </div>
      {/* Sketches stay mounted, so switching tabs keeps their undo history. */}
      {state.files.filter(f => f.sketch).map(f => (
        <div className="file-body" key={f.path} style={f === active ? undefined : { display: "none" }}>
          <Suspense fallback={<div className="file-notice">Opening the sketch…</div>}>
            <SketchPad path={f.path} root={rootPath} visible={visible && f === active} theme={theme} onAddFiles={onAddFiles} onAsk={onAsk}
              onOpen={path => onChange(s => openFile(s, path, { keep: true, sketch: true }))}
              onRenamed={to => onRenamed(f.path, to)}
              onDeleted={() => onChange(s => closeFile(s, f.path))} />
          </Suspense>
        </div>
      ))}
      {active.sketch ? null : active.diff
        ? (
          <div className="file-body" key={fileKey(active)}>
            <DiffReview cwd={active.repo ?? rootPath} path={active.path} mode={active.diff} visible={visible} onChanged={onGitChanged}
              onOpenFile={line => onChange(s => openFile(s, inRepo(active), { keep: true, line }))}
              onAddToPrompt={lines => onAddToPrompt(inRepo(active), lines)} />
          </div>
        )
        : <FileBody key={active.path} tab={tabId} memory={memoryOf(active.path)} onKeep={() => onChange(s => openFile(s, active.path, { keep: true }))} path={active.path} rootPath={rootPath} target={state.target} visible={visible} theme={theme} rendered={picked[active.path] ?? (startsRendered(active.path) && !state.target)} onRendered={on => pick(active.path, on)} onOpen={path => onChange(s => openFile(s, path, { keep: true }))} onAddToPrompt={lines => onAddToPrompt(active.path, lines)} onSketchImage={onSketchImage} onSketchDrawing={onSketchDrawing} />}
    </>
  );
}

// Pages that need script look wrong in the viewer.
function BrowserButton({ path }: { path: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <span className="editor-error file-bar-error" role="alert" title={error}>{error}</span>}
      <button onClick={() => { setError(null); invoke("open_in_browser", { path }).catch(e => setError(String(e))); }} title="Open in browser" aria-label="Open in browser"><Globe size={13} /></button>
    </>
  );
}

const KEYS: ShortcutId[] = ["toggleRendered", "editFile", "saveFile"];

function whyNotEditable(view: Shown): string | null {
  if (view.kind === "tooLarge") return "This file is too large to edit";
  if (view.kind !== "text") return "Only text files can be edited";
  return view.editable ? null : "This file can't be edited here: it is read-only, too large, or has characters that can't be read";
}

function FileBody({ tab, memory, onKeep, path, rootPath, target, visible, theme, rendered, onRendered, onOpen, onAddToPrompt, onSketchImage, onSketchDrawing }: { tab: string; memory: { current: EditorMemory | null }; onKeep: () => void; theme: "dark" | "light"; rendered: boolean; onRendered: (on: boolean) => void; onOpen: (path: string) => void; onSketchImage: (path: string) => void; onSketchDrawing: (kind: string, content: string) => void; path: string; rootPath: string; target?: OpenFiles["target"]; visible: boolean; onAddToPrompt: (lines: LineSpan | null) => void }) {
  const draft = useSyncExternalStore(subscribe, () => getDraft(tab, path));
  const { view, error } = useFileView(tab, path, visible, !!draft?.saving);
  const text = draft ? draft.text : view?.kind === "text" ? view.text : null;
  const rendering = renderingFor(path);
  const [findOpen, setFindOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<LineSpan | null>(null);
  const editor = useRef<EditorApi | null>(null);
  // The lines at the top and with the cursor, for the view that comes next.
  const place = useRef<{ top?: number; cursor?: number } | undefined>(undefined);
  const findWhenReady = useRef(false);
  useEffect(() => {
    // The editor tells its own selection.
    const update = () => { if (!editor.current) setSelection(rootRef.current && selectedLines(rootRef.current)); };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  useShortcuts();
  const canFind = text !== null;
  const canSwitch = canFind && rendering !== null && hasSource(rendering);
  const showRendered = canSwitch && rendered;
  const editing = !!draft?.editing && !showRendered;
  const noEdit = view && !draft ? whyNotEditable(view) : null;
  const canEdit = !editing && (!!draft || (!!view && !noEdit));
  const shownLine = () => editor.current?.topLine() ?? firstVisibleLine(rootRef.current);
  // What has the focus may go with the old view.
  const holdFocus = () => rootRef.current?.focus();
  const openFind = () => {
    onRendered(false);
    if (!draft?.editing) setFindOpen(true);
    else if (editor.current) editor.current.find();
    else findWhenReady.current = true;
  };
  const switchView = () => { setFindOpen(false); onRendered(!rendered); };
  const edit = () => {
    if (!canEdit) return;
    place.current = { top: shownLine(), cursor: selection?.start };
    setFindOpen(false);
    onRendered(false);
    startEdit(tab, path, view?.kind === "text" ? view : null);
    onKeep();
    holdFocus();
  };
  const done = () => { place.current = { top: shownLine() }; holdFocus(); stopEdit(tab, path); };
  const editorReady = () => {
    place.current = undefined;
    if (findWhenReady.current) editor.current!.find();
    // Never from the terminal, or another place where the user is typing.
    else if (rootRef.current?.contains(document.activeElement)) editor.current!.focus();
    findWhenReady.current = false;
  };
  useEffect(() => { if (!editing) place.current = undefined; });
  useEffect(() => { if (!editing) setSelection(null); }, [editing]);

  const actions = useRef<Partial<Record<ShortcutId, () => void>>>({});
  actions.current = { toggleRendered: canSwitch ? switchView : undefined, editFile: edit, saveFile: () => { saveDraft(tab, path); } };
  // On the window, before the page: the focus may be in the file list, or nowhere after a click.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      const id = KEYS.find(id => matches(id, e));
      if (!id || !actions.current[id]) return;
      const from = e.target instanceof Element ? e.target : document.body;
      const tab = rootRef.current?.closest(".terminal-wrapper") ?? rootRef.current;
      if (from !== document.body && !tab?.contains(from)) return;
      // In the terminal and in text fields the first one pastes. The others belong to the viewer and the file list.
      if (id === "toggleRendered") { if (from.closest(".xterm, textarea, input:not([type=checkbox])")) return; }
      else if (from !== document.body && !from.closest(".file-tabs, .file-body") && !from.closest(".terminal-side-panel")?.querySelector(".file-panel-header")) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (id === "toggleRendered" && rootRef.current?.contains(from)) holdFocus();
      actions.current[id]!();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible]);
  const inRoot = path.toLowerCase().startsWith(rootPath.toLowerCase());
  const shownPath = inRoot ? path.slice(rootPath.length).replace(/^[\\/]+/, "") : path;

  return (
    <div className="file-body" ref={rootRef} tabIndex={-1} onKeyDownCapture={e => {
      // Before the editor, which has keys of its own.
      const act = matches("findInFile", e) && canFind ? openFind : matches("addToPrompt", e) ? () => onAddToPrompt(selection) : null;
      if (act) { e.preventDefault(); e.stopPropagation(); act(); }
    }}>
      <div className="file-bar">
        <span className="file-bar-path" title={path}>{shownPath}</span>
        {canEdit && <button onClick={edit} title={withKeys("Edit", "editFile")} aria-label="Edit"><Pencil size={13} /></button>}
        {noEdit && <span className="file-bar-off" role="img" title={noEdit} aria-label={noEdit}><PencilOff size={13} /></span>}
        <button onMouseDown={e => e.preventDefault()} onClick={() => onAddToPrompt(selection)} title={withKeys("Add to the prompt", "addToPrompt")}>
          <MessageSquarePlus size={13} />{selection && <span>{selection.end > selection.start ? `Lines ${selection.start}–${selection.end}` : `Line ${selection.start}`}</span>}
        </button>
        {(view?.kind === "image" || canFind) && isImagePath(path) && <button onClick={() => onSketchImage(path)} title="Sketch on this image"><PencilRuler size={13} /></button>}
        {text !== null && /\.(mmd|mermaid|excalidraw)$/i.test(path) && <button onClick={() => onSketchDrawing(/excalidraw$/i.test(path) ? "json" : "mmd", text)} title="Open a copy on the canvas"><PencilRuler size={13} /></button>}
        {canSwitch && (
          <button onClick={switchView} title={withKeys(rendered ? "Show source" : "Show formatted", "toggleRendered")} aria-label={rendered ? "Show source" : "Show formatted"}>{rendered ? <Code size={13} /> : <BookOpen size={13} />}</button>
        )}
        {canFind && <button onClick={openFind} title={withKeys("Find in file", "findInFile")}><Search size={13} /></button>}
        {(rendering === "html" || rendering === "svg" || rendering === "pdf") && <BrowserButton path={path} />}
        <EditorButton path={path} line={() => selection?.start ?? shownLine()} />
        <button onClick={() => invoke("reveal_in_explorer", { path }).catch(() => {})} title="Reveal in folder"><FolderOpen size={13} /></button>
      </div>
      {draft && (
        <EditBar dirty={isDirty(draft)} state={draft.gone ? "deleted" : draft.theirs ? "changed" : "ok"} mixed={draft.mixed ? draft.format?.eol : null} error={draft.error} saving={!!draft.saving}
          onSave={() => saveDraft(tab, path)} onDone={draft.editing ? done : undefined} onKeepMine={() => keepMine(tab, path)} onUseNew={() => takeTheirs(tab, path)} />
      )}
      {error && !draft?.gone && <div className="file-notice file-notice-error">{view || draft ? "This file can no longer be read. Showing the last version." : `This file can't be opened: ${error}`}</div>}
      {!draft && view?.kind === "binary" && <div className="file-notice">Binary file ({formatSize(view.size)}), nothing to show.</div>}
      {!draft && view?.kind === "tooLarge" && <div className="file-notice">This file is too large to show here ({formatSize(view.size)}).</div>}
      {rendering && (showRendered || (!draft && (view?.kind === "image" || view?.kind === "document"))) && (
        <Suspense fallback={null}>
          <RenderedFile path={path} text={text} version={draft ? draft.theirs?.version ?? draft.base : view!.version} unsaved={!!draft && isDirty(draft)} rendering={rendering} root={rootPath} theme={theme} onOpen={onOpen} onShowSource={() => onRendered(false)} />
        </Suspense>
      )}
      {text !== null && !showRendered && !editing && <CodeView path={path} text={text} line={place.current?.top} target={target} findOpen={findOpen} onCloseFind={() => { setFindOpen(false); rootRef.current?.focus(); }} />}
      {text !== null && editing && (
        <Suspense fallback={<CodeView path={path} text={text} line={place.current?.top} findOpen={false} onCloseFind={() => {}} />}>
          <CodeEditor path={path} value={text} place={place.current} target={target} memory={memory} api={editor} onChange={now => typed(tab, path, now)} onSelect={setSelection} onReady={editorReady} />
        </Suspense>
      )}
    </div>
  );
}
