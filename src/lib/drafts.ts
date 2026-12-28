// Unsaved texts, kept outside React so switching files or views never loses them.
export interface Draft {
  text: string;
  base: string; // version it started from
  original: string; // that version's text, with LF like the editor's
  // The rest belongs to lib/fileEdit, and is here so that it outlives the view too.
  editing?: boolean;
  format?: Format;
  mixed?: boolean; // the file has several line endings, and gets format.eol
  theirs?: DiskText; // what another program wrote meanwhile
  gone?: boolean; // the file was deleted
  saving?: number; // which save is running; 0 = none
  error?: string | null;
}
export interface Format { encoding: "utf8" | "utf8bom" | "utf16le" | "utf16be"; eol: "lf" | "crlf" }
export interface DiskText { version: string; text: string | null; format?: Format; mixed?: boolean } // null = nothing that can be edited

const tabs = new Map<string, Map<string, Draft>>();
const listeners = new Set<() => void>();
const changed = () => { for (const fn of [...listeners]) fn(); };

export const getDraft = (tab: string, path: string): Draft | undefined => tabs.get(tab)?.get(path);

export function setDraft(tab: string, path: string, draft: Draft | null): void {
  const files = tabs.get(tab);
  if (draft) {
    if (files) files.set(path, draft); else tabs.set(tab, new Map([[path, draft]]));
  } else {
    if (!files?.delete(path)) return;
    if (!files.size) tabs.delete(tab);
  }
  changed();
}

export function unsaved(tab?: string): { tab: string; path: string }[] {
  return [...tabs].filter(([id]) => tab === undefined || id === tab)
    .flatMap(([id, files]) => [...files].filter(([, d]) => d.text !== d.original).map(([path]) => ({ tab: id, path })));
}

export function moveDraft(tab: string, from: string, to: string): void {
  const draft = getDraft(tab, from);
  if (!draft) return;
  setDraft(tab, from, null);
  setDraft(tab, to, { ...draft, saving: 0 });
}

export function dropTab(tab: string): void {
  if (tabs.delete(tab)) changed();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
