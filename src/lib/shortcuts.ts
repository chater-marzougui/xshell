import { useSyncExternalStore } from "react";
import { tabSlot } from "./tabNames";

export type ShortcutId = "quickActions" | "recentTab" | "findFiles" | "findFilesOutside" | "searchText" | "sketch" | "findInTerminal" | "addToPrompt" | "findInFile" | "toggleRendered" | "editFile" | "saveFile";
export interface ShortcutInfo { id: ShortcutId; label: string; group: "Everywhere" | "Files" | "Terminal"; keys: string }  // keys = default

export const SHORTCUTS: ShortcutInfo[] = [
  { id: "quickActions", label: "Quick actions", group: "Everywhere", keys: "Ctrl+K" },
  { id: "recentTab", label: "Go to the tab used before", group: "Everywhere", keys: "Ctrl+Tab" },
  { id: "findFiles", label: "Find files", group: "Everywhere", keys: "Ctrl+Shift+P" },
  { id: "findFilesOutside", label: "Find files, outside the terminal", group: "Everywhere", keys: "Ctrl+P" },
  { id: "searchText", label: "Search text", group: "Everywhere", keys: "Ctrl+Shift+F" },
  { id: "sketch", label: "Open a sketch", group: "Everywhere", keys: "Ctrl+Shift+D" },
  { id: "findInFile", label: "Find in file", group: "Files", keys: "Ctrl+F" },
  { id: "addToPrompt", label: "Add to the prompt", group: "Files", keys: "Ctrl+L" },
  { id: "toggleRendered", label: "Switch between source and rendered", group: "Files", keys: "Ctrl+Shift+V" },
  { id: "editFile", label: "Edit the open file", group: "Files", keys: "Ctrl+E" },
  { id: "saveFile", label: "Save the open file", group: "Files", keys: "Ctrl+S" },
  { id: "findInTerminal", label: "Find in terminal", group: "Terminal", keys: "F3" },
];

export type KeyInput = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;
export type CustomShortcuts = Partial<Record<ShortcutId, string | null>>;

const onMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
const LONE = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "NumLock", "ScrollLock", "Fn", "Dead", "Process", "Unidentified"]);

// "Ctrl+Shift+P"; null for a lone modifier.
export function chordOf(ev: KeyInput, mac = onMac()): string | null {
  if (LONE.has(ev.key)) return null;
  // The tab keys go by the key's place (AZERTY types "&" on 1), so their chord does too.
  const slot = tabSlot(ev, mac);
  const key = slot !== null ? String(slot + 1) : ev.key === " " ? "Space" : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
  return [ev.ctrlKey && "Ctrl", ev.altKey && "Alt", ev.shiftKey && "Shift", ev.metaKey && "Cmd", key].filter(Boolean).join("+");
}

function defaultKeys(keys: string, mac: boolean): string {
  // Ctrl+Tab is Ctrl on a Mac too: Cmd+Tab is the system's.
  if (!mac || !keys.startsWith("Ctrl+") || keys === "Ctrl+Tab") return keys;
  const parts = keys.slice("Ctrl+".length).split("+");
  parts.splice(-1, 0, "Cmd");
  return parts.join("+");
}

let custom: CustomShortcuts = {};
let recording = false;
const listeners = new Set<() => void>();

function keysOf(id: ShortcutId, mac: boolean): string | null {
  const own = custom[id];
  return own !== undefined ? own : defaultKeys(SHORTCUTS.find(s => s.id === id)!.keys, mac);
}

export function matches(id: ShortcutId, ev: KeyInput, mac = onMac()): boolean {
  if (recording) return false;
  const chord = chordOf(ev, mac);
  return chord !== null && chord === keysOf(id, mac);
}

// "" when switched off.
export function shortcutLabel(id: ShortcutId): string {
  return keysOf(id, onMac()) ?? "";
}

export function withKeys(text: string, id: ShortcutId): string {
  const keys = shortcutLabel(id);
  return keys ? `${text} (${keys})` : text;
}

// Takes what was stored, which may be anything.
export function setShortcuts(stored: CustomShortcuts): void {
  custom = Object.fromEntries(SHORTCUTS.flatMap(({ id }) => {
    const keys = stored?.[id];
    return keys === null || typeof keys === "string" ? [[id, keys]] : [];
  }));
  listeners.forEach(fn => fn());
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

// The changed shortcuts, and a new render when they change.
export function useShortcuts(): CustomShortcuts {
  return useSyncExternalStore(subscribe, () => custom);
}

export function defaultOf(id: ShortcutId): string {
  return defaultKeys(SHORTCUTS.find(s => s.id === id)!.keys, onMac());
}

// Why a chord can't be used.
export function refusal(id: ShortcutId, chord: string): string | null {
  const mac = onMac();
  const parts = chord.split(/\+(?=.)/);
  const key = parts.pop()!;
  const ctrl = parts.includes("Ctrl");
  // Copy, paste and the like, on the Mac's Cmd too.
  const editing = /^Ctrl\+[CVXAZ]$/.test(chord) || (mac && /^Cmd\+[CVXAZ]$/.test(chord));
  if (editing || chord === "Alt+F4" || (mac ? /^Cmd\+[1-9]$/ : /^Alt\+[1-9]$/).test(chord)
    || (ctrl && /^[+\-=0_]$/.test(key)) || /^(Enter|Escape|Backspace)$/.test(key)) return "This one is reserved";
  if (ctrl && parts.includes("Alt") && (key.length === 1 || key === "Space")) return "Ctrl+Alt types characters on some keyboards";
  if (!ctrl && !parts.includes("Alt") && !parts.includes("Cmd") && !/^F([1-9]|1\d|2[0-4])$/.test(key)) return "Use Ctrl, Alt or an F key";
  const other = SHORTCUTS.find(s => s.id !== id && keysOf(s.id, mac) === chord);
  return other ? `Used by ${other.label}` : null;
}

export function setRecording(on: boolean): void { recording = on; }
export function isRecording(): boolean { return recording; }
