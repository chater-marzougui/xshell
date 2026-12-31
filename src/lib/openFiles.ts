import type { DiffMode } from "./diff";

// Files open in the viewer. A single click shows a file in one reusable preview tab; keeping it
// (double-click) gives it a tab of its own.
// `rendered`: starts drawn, also a kind of file that starts as text.
// `repo`: folder of the repository that `path` of a diff belongs to, when it is not the project.
export interface OpenFile { path: string; preview: boolean; diff?: DiffMode; repo?: string; sketch?: boolean; rendered?: boolean }
export interface OpenFiles {
  files: OpenFile[];
  active: string | null;
  // Line to scroll to in the active file; `seq` makes a repeated jump to one line distinct.
  target?: { line: number; seq: number };
}

// `active` and closeFile() use this key: a file and its changes can be open side by side.
export const fileKey = (f: Pick<OpenFile, "path" | "diff" | "repo">): string => (f.diff ? [f.diff, f.repo, f.path].filter(Boolean).join(":") : f.path);

export const NO_FILES: OpenFiles = { files: [], active: null };

let jumps = 0;

export function openFile(state: OpenFiles, path: string, { keep = false, line, diff, repo, sketch, rendered }: { keep?: boolean; line?: number; diff?: DiffMode; repo?: string; sketch?: boolean; rendered?: boolean } = {}): OpenFiles {
  const key = fileKey({ path, diff, repo });
  const existing = state.files.some(f => fileKey(f) === key);
  const files = existing
    ? state.files.map(f => (fileKey(f) === key && keep ? { ...f, preview: false, ...(rendered && { rendered }) } : f))
    : [...state.files.filter(f => keep || !f.preview), { path, preview: !keep, ...(diff && { diff }), ...(repo && { repo }), ...(sketch && { sketch }), ...(rendered && { rendered }) }];
  return { files, active: key, target: line === undefined ? undefined : { line, seq: ++jumps } };
}

export function closeFile(state: OpenFiles, key: string): OpenFiles {
  const index = state.files.findIndex(f => fileKey(f) === key);
  const files = state.files.filter(f => fileKey(f) !== key);
  if (files.length === 0) return NO_FILES;
  if (state.active !== key) return { ...state, files };
  return { files, active: fileKey(files[Math.min(index, files.length - 1)]) };
}

export function renameFile(state: OpenFiles, from: string, to: string): OpenFiles {
  return {
    ...state,
    files: state.files.map(f => (f.path === from ? { ...f, path: to } : f)),
    active: state.active === from ? to : state.active,
  };
}

// Shows a file beside the terminal of a tab, from outside of it.
const SHOW = "xshell-show-file";
export const showFile = (tabId: string, path: string) => window.dispatchEvent(new CustomEvent(SHOW, { detail: { tabId, path } }));
export function onShowFile(tabId: string, show: (path: string) => void): () => void {
  const listen = (e: Event) => { const { detail } = e as CustomEvent<{ tabId: string; path: string }>; if (detail.tabId === tabId) show(detail.path); };
  window.addEventListener(SHOW, listen);
  return () => window.removeEventListener(SHOW, listen);
}
