import type { DiffMode } from "./diff";

// Files open in the viewer. A single click shows a file in one reusable preview tab; keeping it
// (double-click) gives it a tab of its own.
export interface OpenFile { path: string; preview: boolean; diff?: DiffMode; sketch?: boolean }
export interface OpenFiles {
  files: OpenFile[];
  active: string | null;
  // Line to scroll to in the active file; `seq` makes a repeated jump to one line distinct.
  target?: { line: number; seq: number };
}

// `active` and closeFile() use this key: a file and its changes can be open side by side.
export const fileKey = (f: Pick<OpenFile, "path" | "diff">): string => (f.diff ? `${f.diff}:${f.path}` : f.path);

export const NO_FILES: OpenFiles = { files: [], active: null };

let jumps = 0;

export function openFile(state: OpenFiles, path: string, { keep = false, line, diff, sketch }: { keep?: boolean; line?: number; diff?: DiffMode; sketch?: boolean } = {}): OpenFiles {
  const key = fileKey({ path, diff });
  const existing = state.files.some(f => fileKey(f) === key);
  const files = existing
    ? state.files.map(f => (fileKey(f) === key && keep ? { ...f, preview: false } : f))
    : [...state.files.filter(f => keep || !f.preview), { path, preview: !keep, ...(diff && { diff }), ...(sketch && { sketch }) }];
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
