import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FileDiff, PencilRuler, X } from "lucide-react";
import { DiffReview } from "./DiffReview";
import { FileBody, type LineSpan } from "./FileBody";
import type { EditorMemory } from "./CodeEditor";
import { baseName } from "../lib/closing";
import { subscribe, unsaved } from "../lib/drafts";
import { joinRepo } from "../lib/editors";
import { fileIconUrl } from "../lib/fileIcons";
import { startsRendered } from "../lib/fileViews";
import { closeFile, fileKey, openFile, type OpenFiles } from "../lib/openFiles";
import { sketchName } from "../lib/sketch";

// Large, and most sessions never draw.
const SketchPad = lazy(() => import("./SketchPad"));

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
        : <FileBody key={active.path} tab={tabId} memory={memoryOf(active.path)} onKeep={() => onChange(s => openFile(s, active.path, { keep: true }))} path={active.path} rootPath={rootPath} target={state.target} visible={visible} theme={theme} rendered={picked[active.path] ?? ((active.rendered || startsRendered(active.path)) && !state.target)} onRendered={on => pick(active.path, on)} onOpen={path => onChange(s => openFile(s, path, { keep: true }))} onAddToPrompt={lines => onAddToPrompt(active.path, lines)} onSketchImage={onSketchImage} onSketchDrawing={onSketchDrawing} />}
    </>
  );
}
