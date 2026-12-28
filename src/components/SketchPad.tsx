import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CaptureUpdateAction, convertToExcalidrawElements, Excalidraw, exportToBlob, getSceneVersion, MainMenu, restore, serializeAsJSON } from "@excalidraw/excalidraw";
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { ChevronDown, MessageSquarePlus, Plus, Sparkles, Trash2 } from "lucide-react";
import { askToDraw, isAgentDrawing, parseDrawing, placeDrawing, type Drawing } from "../lib/drawing";
import { blobToBase64 } from "../lib/blob";
import { DROP_PATHS_EVENT } from "../lib/pathDrag";
import { matches, useShortcuts, withKeys } from "../lib/shortcuts";
import { exportSize, imageFileName, isImagePath, shapesToSend, sketchName } from "../lib/sketch";
import { loadPicture } from "../lib/sketchPicture";

// Fonts come from the app itself (see vite.config.ts), so drawing works offline.
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = "/assets/excalidraw/";

const SAVE_DELAY_MS = 500;
const REFRESH_MS = 2000;
const DRAWING_POLL_MS = 1000;
// Zoom out until everything shows, clear of the toolbars that float over the canvas.
const FIT = { fitToContent: true, canvasOffsets: { top: 90, bottom: 80, left: 20, right: 60 } } as const;
// The default stroke turns light on the dark theme and vanishes on a white screenshot.
const DEFAULT_STROKE = "#1e1e1e", STROKE_ON_PICTURE = "#e03131";

interface Loaded { version: string; content: string }
interface DrawingFile { kind: string; version: string; content: string }
interface SketchInfo { name: string; path: string }

interface Props {
  path: string;
  root: string;
  visible: boolean;
  theme: "dark" | "light";
  onAddFiles: (paths: string[]) => void;
  // Puts text at the prompt. Undefined when the terminal has no agent to ask.
  onAsk?: (text: string) => void;
  onOpen: (path: string) => void;
  onRenamed: (to: string) => void;
  onDeleted: () => void;
}

const signature = (elements: readonly ExcalidrawElement[], background: string, files: BinaryFiles) =>
  `${getSceneVersion(elements)}:${elements.length}:${background}:${Object.keys(files).length}`;

// Boxes are measured at this size and labels drawn at 4/5 of it: the handwriting font is wider.
const MERMAID = { themeVariables: { fontSize: "25px" } };

async function drawingScene(drawing: Drawing): Promise<{ elements: readonly ExcalidrawElement[]; files: BinaryFiles }> {
  if ("scene" in drawing) return restore(drawing.scene as Parameters<typeof restore>[0], null, null);
  let skeletons: unknown = "skeletons" in drawing && drawing.skeletons, files: BinaryFiles = {};
  if ("mermaid" in drawing) {
    const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
    const result = await parseMermaidToExcalidraw(drawing.mermaid, MERMAID);
    skeletons = result.elements;
    files = (result.files ?? {}) as BinaryFiles;
  }
  return { elements: convertToExcalidrawElements(skeletons as Parameters<typeof convertToExcalidrawElements>[0], { regenerateIds: true }), files };
}

export default function SketchPad({ path, root, visible, theme, onAddFiles, onAsk, onOpen, onRenamed, onDeleted }: Props) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [initial, setInitial] = useState<ExcalidrawInitialDataState | null>(null);
  useShortcuts();
  const [unreadable, setUnreadable] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [empty, setEmpty] = useState(true);
  const [hasSelection, setHasSelection] = useState(false);
  const [name, setName] = useState(sketchName(path));
  const [list, setList] = useState<SketchInfo[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // What is on disk, as far as this pad knows, and what still has to go there.
  const version = useRef<string | null>(null);
  const saved = useRef<string | null>(null);
  const unsaved = useRef<{ content: () => string; signature: string } | null>(null);
  const timer = useRef(0);
  const strokeChosen = useRef(false);
  const saving = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      const next = unsaved.current;
      if (!next) return;
      try {
        version.current = await invoke<string>("save_sketch", { path, content: next.content() });
        saved.current = next.signature;
        if (unsaved.current === next) unsaved.current = null;
        setProblem(null);
      } catch (e) { setProblem(`This sketch could not be saved: ${e}`); }
    });
    return saving.current;
  }, [path]);
  useEffect(() => () => { flush(); }, [flush]);

  useEffect(() => {
    let alive = true;
    invoke<Loaded | null>("load_sketch", { path, known: null })
      .then(l => {
        if (!alive) return;
        version.current = l?.version ?? null;
        setInitial(l ? { ...restore(JSON.parse(l.content), null, null) } : {});
      })
      // Never offer an empty canvas here: saving it would replace the file.
      .catch(() => { if (alive) setUnreadable(true); });
    return () => { alive = false; };
  }, [path]);

  // Show all of a sketch when it opens.
  useEffect(() => {
    if (!api) return;
    const frame = requestAnimationFrame(() => { if (api.getSceneElements().length) api.scrollToContent(undefined, FIT); });
    return () => cancelAnimationFrame(frame);
  }, [api]);

  // The same sketch can be open in another tab.
  useEffect(() => {
    if (!visible || !api) return;
    const refresh = async () => {
      if (unsaved.current) return;
      const l = await invoke<Loaded | null>("load_sketch", { path, known: version.current }).catch(() => null);
      if (!l || unsaved.current || l.version === version.current) return;
      const scene = restore(JSON.parse(l.content), null, null);
      const wasEmpty = api.getSceneElements().length === 0;
      version.current = l.version;
      saved.current = null;
      api.addFiles(Object.values(scene.files));
      api.updateScene({ elements: scene.elements, appState: { viewBackgroundColor: scene.appState.viewBackgroundColor }, captureUpdate: CaptureUpdateAction.NEVER });
      if (wasEmpty) api.scrollToContent(undefined, FIT);
    };
    refresh();
    const id = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [visible, api, path]);

  // Drawings the agent made for this sketch, also while another file is in front.
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    if (!api) return;
    let busy = false, failed = "";
    const check = async () => {
      if (busy) return;
      busy = true;
      const file = await invoke<DrawingFile | null>("read_sketch_drawing", { path }).catch(() => null);
      if (file && file.version !== failed) {
        try {
          const scene = await drawingScene(parseDrawing(file.kind, file.content));
          const current = api.getSceneElementsIncludingDeleted();
          const drawn = placeDrawing(current, scene.elements.filter(e => !e.isDeleted));
          api.addFiles(Object.values(scene.files));
          api.updateScene({ elements: [...current.map(e => (isAgentDrawing(e) && !e.isDeleted ? { ...e, isDeleted: true } : e)), ...drawn], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
          await invoke("accept_sketch_drawing", { path, version: file.version });
          setProblem(null);
          onOpenRef.current(path);
          requestAnimationFrame(() => api.scrollToContent(drawn, FIT));
        } catch (e) {
          // Perhaps still being written: the next version is tried again.
          failed = file.version;
          setProblem(`The agent's drawing can't be shown: ${e instanceof Error ? e.message : e}`);
        }
      }
      busy = false;
    };
    const id = window.setInterval(check, DRAWING_POLL_MS);
    return () => window.clearInterval(id);
  }, [api, path]);

  const onChange = useCallback((elements: readonly ExcalidrawElement[], state: AppState, files: BinaryFiles) => {
    const shown = elements.filter(e => !e.isDeleted);
    setEmpty(shown.length === 0);
    setHasSelection(shown.some(e => state.selectedElementIds[e.id]));
    if (api && !strokeChosen.current && shown.some(e => e.type === "image")) {
      strokeChosen.current = true;
      if (state.currentItemStrokeColor === DEFAULT_STROKE) api.updateScene({ appState: { currentItemStrokeColor: STROKE_ON_PICTURE } });
    }
    if (state.isLoading) return;
    const now = signature(elements, state.viewBackgroundColor, files);
    if (saved.current === null) { saved.current = now; return; } // just loaded
    if (now === (unsaved.current?.signature ?? saved.current)) return;
    unsaved.current = { signature: now, content: () => serializeAsJSON(elements, state, files, "local") };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  }, [flush, api]);

  // Image files dropped from the OS or the file explorer.
  useEffect(() => {
    const pad = rootRef.current;
    if (!pad || !api) return;
    const onDrop = async (e: Event) => {
      const images = (e as CustomEvent<string[]>).detail.filter(isImagePath);
      if (images.length === 0) { setProblem("Only images can be dropped on a sketch."); return; }
      const { scrollX, scrollY, width, height, zoom } = api.getAppState();
      const centre = { x: width / 2 / zoom.value - scrollX, y: height / 2 / zoom.value - scrollY };
      try {
        const pictures = await Promise.all(images.map(p => loadPicture(p, centre)));
        setProblem(null);
        api.addFiles(pictures.map(p => p.file as BinaryFileData));
        const added = restore({ elements: pictures.map(p => p.element) as unknown as ExcalidrawElement[] }, null, null).elements;
        api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
        api.scrollToContent(added, FIT);
      } catch { setProblem("This image can't be opened."); }
    };
    pad.addEventListener(DROP_PATHS_EVENT, onDrop);
    return () => pad.removeEventListener(DROP_PATHS_EVENT, onDrop);
  }, [api]);

  const addToPrompt = async (selectionOnly = false) => {
    if (!api) return;
    // Text still being typed joins the sketch when its editor loses focus.
    if (document.activeElement instanceof HTMLTextAreaElement) { document.activeElement.blur(); await new Promise(requestAnimationFrame); }
    const state = api.getAppState();
    const elements = shapesToSend(api.getSceneElements(), selectionOnly ? state.selectedElementIds : {}) as NonDeletedExcalidrawElement[];
    if (elements.length === 0) return;
    try {
      const blob = await exportToBlob({
        elements, files: api.getFiles(), mimeType: "image/png", exportPadding: 16, getDimensions: exportSize,
        // Always the light version: agents read dark-on-white best.
        appState: { exportBackground: true, exportWithDarkMode: false, viewBackgroundColor: state.viewBackgroundColor },
      });
      onAddFiles([await invoke<string>("save_dropped_file", { bytesBase64: await blobToBase64(blob), name: imageFileName(path) })]);
      setProblem(null);
    } catch (e) { setProblem(`The sketch could not be added: ${e}`); }
  };

  const ask = async () => onAsk?.(askToDraw(await invoke<string>("sketch_drawing_stem", { path })));

  const rename = async () => {
    if (name.trim() === sketchName(path)) { setName(sketchName(path)); return; }
    await flush();
    try { onRenamed(await invoke<string>("rename_sketch", { path, name })); }
    catch (e) { setProblem(String(e)); setName(sketchName(path)); }
  };
  const newSketch = async () => { await flush(); onOpen(await invoke<string>("new_sketch", { root })); };
  const toggleList = async () => {
    if (list) { setList(null); return; }
    await flush();
    setList(await invoke<SketchInfo[]>("list_sketches", { root }));
  };
  const remove = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    window.clearTimeout(timer.current);
    unsaved.current = null;
    await saving.current;
    try { await invoke("delete_sketch", { path }); onDeleted(); }
    catch (e) { setProblem(String(e)); }
  };

  return (
    <>
      <div className="file-bar sketch-bar">
        <input className="sketch-name" value={name} aria-label="Sketch name" title="Rename" spellCheck={false}
          onChange={e => setName(e.target.value)} onBlur={rename}
          onKeyDown={e => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(sketchName(path));
          }} />
        <button onClick={toggleList} title="Sketches in this project" aria-expanded={!!list}><ChevronDown size={13} /></button>
        <button onClick={newSketch} title="New sketch"><Plus size={13} /></button>
        <button onClick={remove} onBlur={() => setConfirmDelete(false)} title="Delete this sketch"><Trash2 size={13} />{confirmDelete && <span>Delete?</span>}</button>
        <span className="sketch-bar-space" />
        {onAsk && <button className="diff-action" onClick={ask} title="Let the agent draw here: finish the sentence at the prompt"><Sparkles size={13} />Ask to draw</button>}
        {/* Separate, because a shape stays selected after drawing it. */}
        {hasSelection && <button className="diff-action" onClick={() => addToPrompt(true)} title="Add only the selected shapes to the prompt">Selection only</button>}
        <button className="diff-action" disabled={empty} onClick={() => addToPrompt()} title={withKeys("Add as an image to the prompt", "addToPrompt")}>
          <MessageSquarePlus size={13} />Add to prompt
        </button>
        {list && (
          <div className="sketch-list" role="menu">
            {list.length === 0 && <div className="sketch-list-empty">No saved sketches yet</div>}
            {list.map(s => <button key={s.path} role="menuitem" className={s.path === path ? "active" : ""} onClick={() => { setList(null); onOpen(s.path); }}>{s.name}</button>)}
          </div>
        )}
      </div>
      {problem && <div className="file-notice file-notice-error" role="alert">{problem}</div>}
      {unreadable && <div className="file-notice">This sketch can't be read.</div>}
      <div className="sketch-pad" ref={rootRef}
        // The canvas does not notice when only its position changes.
        onPointerEnter={() => api?.refresh()}
        onPointerDownCapture={() => setList(null)}
        onKeyDownCapture={e => {
          if (matches("addToPrompt", e)) { e.preventDefault(); e.stopPropagation(); addToPrompt(); }
        }}
        onClickCapture={e => {
          // Links would replace the app itself.
          const href = (e.target as HTMLElement).closest?.("a")?.getAttribute("href");
          if (href && /^https?:/.test(href)) { e.preventDefault(); invoke("open_url", { url: href }).catch(() => {}); }
        }}>
        {initial && (
          <Excalidraw excalidrawAPI={setApi} initialData={initial} onChange={onChange} theme={theme} aiEnabled={false} autoFocus
            validateEmbeddable={false}
            onLinkOpen={(element, event) => { event.preventDefault(); if (element.link && /^https?:/.test(element.link)) invoke("open_url", { url: element.link }).catch(() => {}); }}
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false } }}>
            <MainMenu>
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.Help />
              <MainMenu.Separator />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
            </MainMenu>
          </Excalidraw>
        )}
      </div>
    </>
  );
}
