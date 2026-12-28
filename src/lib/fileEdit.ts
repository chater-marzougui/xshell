// Editing a file that other programs change too. Everything known about an edit is in its draft,
// so it goes on while the file is not shown. A draft is there while the file is being edited, and
// afterwards for as long as it has unsaved text.

import { invoke } from "@tauri-apps/api/core";
import { getDraft, setDraft, type DiskText, type Draft, type Format } from "./drafts";

export interface TextView { kind: "text"; text: string; version: string; editable: boolean; reason: string | null; eol: "lf" | "crlf" | "mixed"; encoding: Format["encoding"] }

export const toLf = (text: string) => text.replace(/\r\n?/g, "\n");
export const isDirty = (d: Draft) => d.text !== d.original;
// A changed file needs an answer first: saving over it would only be refused.
export const canSave = (d: Draft) => !d.saving && (!!d.gone || (isDirty(d) && !d.theirs));

// As save.rs decides it.
function commonEnding(text: string): "lf" | "crlf" {
  const crlf = text.split("\r\n").length, lines = text.split("\n").length;
  return crlf - 1 > lines - crlf ? "crlf" : "lf";
}

// Kept with the view: the same one is looked at again and again.
const disks = new WeakMap<TextView, DiskText>();
export function diskOf(view: TextView): DiskText {
  let disk = disks.get(view);
  if (!disk) disks.set(view, disk = readDisk(view));
  return disk;
}

function readDisk(view: TextView): DiskText {
  if (!view.editable) return { version: view.version, text: null };
  const mixed = view.eol === "mixed";
  return { version: view.version, text: toLf(view.text), mixed, format: { encoding: view.encoding, eol: view.eol === "mixed" ? commonEnding(view.text) : view.eol } };
}

const put = (tab: string, path: string, d: Draft) => setDraft(tab, path, d.editing || isDirty(d) ? d : null);

// The version on disk becomes the one that is edited.
function adopt(tab: string, path: string, { version, text, format, mixed }: DiskText, editing?: boolean) {
  if (text === null) setDraft(tab, path, null);
  else put(tab, path, { text, original: text, base: version, format, mixed, editing });
}

export function startEdit(tab: string, path: string, view: TextView | null): void {
  const d = getDraft(tab, path);
  if (d) setDraft(tab, path, { ...d, editing: true });
  else if (view?.editable) adopt(tab, path, diskOf(view), true);
}

export function stopEdit(tab: string, path: string): void {
  const d = getDraft(tab, path);
  if (d) put(tab, path, { ...d, editing: false });
}

export function typed(tab: string, path: string, text: string): void {
  const d = getDraft(tab, path);
  if (d) setDraft(tab, path, { ...d, text });
}

// Each time the file was looked at. Never touches unsaved text.
export function seeDisk(tab: string, path: string, disk: DiskText | { missing: true }): void {
  const d = getDraft(tab, path);
  if (!d || d.saving) return;
  if ("missing" in disk) { if (!d.gone) setDraft(tab, path, { ...d, gone: true, theirs: undefined }); return; }
  if (disk.version === d.base) { if (d.gone || d.theirs) setDraft(tab, path, { ...d, gone: false, theirs: undefined }); return; }
  if (!isDirty(d) || d.text === disk.text) adopt(tab, path, disk, d.editing);
  else if (d.gone || d.theirs?.version !== disk.version) setDraft(tab, path, { ...d, gone: false, theirs: disk });
}

// The next save replaces the version that was announced. A later one is asked about again.
export function keepMine(tab: string, path: string): void {
  const d = getDraft(tab, path);
  if (!d?.theirs) return;
  const { version, text, format, mixed } = d.theirs;
  setDraft(tab, path, { ...d, base: version, original: text ?? d.original, format: format ?? d.format, mixed, theirs: undefined, error: null });
}

export function takeTheirs(tab: string, path: string): void {
  const d = getDraft(tab, path);
  if (d?.theirs) adopt(tab, path, d.theirs, d.editing);
}

let saves = 0;

// `saved` gets what is on disk now, before the draft goes.
export async function saveDraft(tab: string, path: string, saved?: (view: TextView) => void): Promise<void> {
  const d = getDraft(tab, path);
  if (!d || !canSave(d)) return;
  const saving = ++saves;
  // The draft may be gone when the save ends, or be another one.
  const end = (change: Partial<Draft>) => {
    const now = getDraft(tab, path);
    if (now?.saving === saving) put(tab, path, { ...now, saving: 0, ...change });
  };
  setDraft(tab, path, { ...d, saving, error: null });
  try {
    const base = await invoke<string>("save_file", { path, text: d.text, base: d.gone ? "deleted" : d.base, format: d.format ?? null });
    const { encoding, eol } = d.format ?? { encoding: "utf8", eol: "lf" };
    saved?.({ kind: "text", text: d.text, version: base, editable: true, reason: null, eol, encoding });
    end({ base, original: d.text, gone: false, mixed: false });
  } catch (e) {
    // Changed again: the next look at the file finds out how.
    end({ error: String(e) === "changed" ? null : String(e) });
  }
}
