// Unsaved texts, kept outside React so switching files or views never loses them.
export interface Draft { text: string; base: string; original: string } // base = version it started from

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

export function dropTab(tab: string): void {
  if (tabs.delete(tab)) changed();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
