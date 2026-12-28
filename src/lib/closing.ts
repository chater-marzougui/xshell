// What stands in the way of closing the window; null = nothing.
export interface CloseQuestion { title: string; lines: string[] }

export function closeQuestion({ busy, unsaved }: { busy: string[]; unsaved: string[] }): CloseQuestion | null {
  const agents = busy.length === 1 ? "1 agent is still working" : `${busy.length} agents are still working`;
  const files = unsaved.length === 1 ? "1 file has unsaved changes" : `${unsaved.length} files have unsaved changes`;
  if (busy.length && unsaved.length) return { title: "Close xshell?", lines: [`${agents}: ${busy.join(", ")}`, `${files}: ${unsaved.join(", ")}`] };
  if (busy.length) return { title: agents, lines: busy };
  if (unsaved.length) return { title: files, lines: unsaved };
  return null;
}

export const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

// Before unsaved texts are thrown away.
export function unsavedQuestion(paths: string[]): CloseQuestion {
  const names = paths.map(baseName);
  return names.length === 1 ? { title: `${names[0]} has unsaved changes`, lines: [] } : closeQuestion({ busy: [], unsaved: names })!;
}
