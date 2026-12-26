// Files open in the viewer. A single click shows a file in one reusable preview tab; keeping it
// (double-click) gives it a tab of its own.
export interface OpenFile { path: string; preview: boolean }
export interface OpenFiles {
  files: OpenFile[];
  active: string | null;
  // Line to scroll to in the active file; `seq` makes a repeated jump to one line distinct.
  target?: { line: number; seq: number };
}

export const NO_FILES: OpenFiles = { files: [], active: null };

let jumps = 0;

export function openFile(state: OpenFiles, path: string, { keep = false, line }: { keep?: boolean; line?: number } = {}): OpenFiles {
  const existing = state.files.some(f => f.path === path);
  const files = existing
    ? state.files.map(f => (f.path === path && keep ? { ...f, preview: false } : f))
    : [...state.files.filter(f => keep || !f.preview), { path, preview: !keep }];
  return { files, active: path, target: line === undefined ? undefined : { line, seq: ++jumps } };
}

export function closeFile(state: OpenFiles, path: string): OpenFiles {
  const index = state.files.findIndex(f => f.path === path);
  const files = state.files.filter(f => f.path !== path);
  if (files.length === 0) return NO_FILES;
  if (state.active !== path) return { ...state, files };
  return { files, active: files[Math.min(index, files.length - 1)].path };
}
