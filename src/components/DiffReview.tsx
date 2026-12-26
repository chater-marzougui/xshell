import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, FileText, MessageSquarePlus, Minus, RotateCcw } from "lucide-react";
import { hunkPatches, parseDiff, type DiffMode, type DiffRow } from "../lib/diff";
import { highlightLine, langForPath } from "../lib/highlight";

const REFRESH_MS = 2000;
const MODE_LABEL: Record<DiffMode, string> = { unstaged: "Changes", staged: "Kept (staged)", untracked: "New file" };

type HunkAction = "stage" | "unstage" | "undo" | "redo";

interface Hunk { head: DiffRow; rows: DiffRow[]; patch: string }

interface Props {
  cwd: string;
  path: string; // relative to the repository root
  mode: DiffMode;
  visible: boolean;
  onChanged: () => void;
  onOpenFile: (line?: number) => void;
  onAddToPrompt: (lines: { start: number; end: number }) => void;
}

// A file's changes, each of which can be kept (staged) or undone by itself.
export function DiffReview({ cwd, path, mode, visible, onChanged, onOpenFile, onAddToPrompt }: Props) {
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undone, setUndone] = useState<string | null>(null); // the last undone patch, to restore it
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => invoke<string>("git_diff", { cwd, path, mode })
    .then(d => { if (alive.current) { setDiff(d); setError(null); } })
    .catch(e => { if (alive.current) setError(String(e)); }), [cwd, path, mode]);
  useEffect(() => {
    if (!visible) return;
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [visible, load]);

  const { hunks, notes, adds, dels } = useMemo(() => {
    const rows = parseDiff(diff ?? "");
    const patches = hunkPatches(diff ?? "");
    const hunks: Hunk[] = [];
    const notes: string[] = [];
    let adds = 0, dels = 0;
    for (const row of rows) {
      if (row.kind === "hunk") { hunks.push({ head: row, rows: [], patch: patches[hunks.length] }); continue; }
      if (row.kind === "add") adds++;
      if (row.kind === "del") dels++;
      if (hunks.length) hunks[hunks.length - 1].rows.push(row); else notes.push(row.text);
    }
    return { hunks, notes, adds, dels };
  }, [diff]);
  const lang = langForPath(path);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try { await work(); }
    catch { setProblem("The file changed since this was shown, so nothing was done. This is the current version."); }
    await load();
    if (alive.current) setBusy(false);
    onChanged();
  };
  const act = (patch: string, action: HunkAction) => run(async () => {
    await invoke("git_apply_hunk", { cwd, patch, action });
    setUndone(action === "undo" ? patch : null);
  });
  const wholeFile = () => run(() => invoke(mode === "staged" ? "git_unstage" : "git_stage", { cwd, paths: [path] }));
  const lineSpan = (h: Hunk) => {
    const numbers = h.rows.flatMap(r => (r.kind === "add" && r.newNo !== null ? [r.newNo] : []));
    const start = numbers[0] ?? h.rows.find(r => r.newNo !== null)?.newNo ?? 1;
    return { start, end: numbers[numbers.length - 1] ?? start };
  };

  return (
    <>
      <div className="file-bar">
        <span className="file-bar-path" title={path}>{path}</span>
        <span className="diff-header-stats">
          {adds > 0 && <span className="diff-stat-add">+{adds}</span>}
          {dels > 0 && <span className="diff-stat-del">-{dels}</span>}
        </span>
        <span className="diff-header-mode">{MODE_LABEL[mode]}</span>
        <button onClick={() => onOpenFile(hunks[0] && lineSpan(hunks[0]).start)} title="Open the file"><FileText size={13} /></button>
        {hunks.length > 0 && <button className="diff-action" disabled={busy} onClick={wholeFile}>{mode === "staged" ? "Unstage all" : mode === "untracked" ? "Keep file" : "Keep all"}</button>}
      </div>
      {problem && <div className="file-notice file-notice-error" role="alert">{problem}</div>}
      {undone && (
        <div className="file-notice file-notice-error" role="status">Change undone. <button className="diff-action" disabled={busy} onClick={() => act(undone, "redo")}>Restore it</button></div>
      )}
      {error && <div className="file-notice">{error}</div>}
      {diff !== null && !error && hunks.length === 0 && notes.length === 0 && <div className="file-notice">Nothing left to review here.</div>}
      <div className="diff-scroll selectable">
        <div className="diff-view">
          {notes.map((n, i) => <div key={i} className="diff-row diff-note">{n}</div>)}
          {hunks.map((h, i) => (
            <section key={i}>
              <div className="diff-hunk">
                <span className="diff-hunk-label">{h.head.text}</span>
                <span className="diff-hunk-ctx">{h.head.section}</span>
                <span className="diff-hunk-actions">
                  <button className="diff-action" onClick={() => onAddToPrompt(lineSpan(h))} title="Add these lines to the prompt"><MessageSquarePlus size={12} /></button>
                  {mode === "staged" && <button className="diff-action" disabled={busy} onClick={() => act(h.patch, "unstage")}><Minus size={12} />Unstage</button>}
                  {mode === "unstaged" && (
                    <>
                      <button className="diff-action" disabled={busy} onClick={() => act(h.patch, "undo")}><RotateCcw size={12} />Undo</button>
                      <button className="diff-action" disabled={busy} title="Stage this change" onClick={() => act(h.patch, "stage")}><Check size={12} />Keep</button>
                    </>
                  )}
                </span>
              </div>
              {h.rows.map((r, k) => <DiffLine key={k} row={r} lang={lang} />)}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

function DiffLine({ row, lang }: { row: DiffRow; lang: string | null }) {
  const html = useMemo(() => highlightLine(row.text, lang), [row.text, lang]);
  if (row.kind === "note") return <div className="diff-row diff-note">{row.text}</div>;
  return (
    <div className={`diff-row diff-${row.kind}`}>
      <span className="diff-gutter">{row.oldNo ?? ""}</span>
      <span className="diff-gutter">{row.newNo ?? ""}</span>
      <span className="diff-sign">{row.kind === "add" ? "+" : row.kind === "del" ? "-" : ""}</span>
      {html !== null ? <span className="diff-text" dangerouslySetInnerHTML={{ __html: html }} /> : <span className="diff-text">{row.text || " "}</span>}
    </div>
  );
}
