// Web pages and PDFs are shown in frames, which keep the keys and clicks they get from the page.
// On Windows the keys come back through Rust (frame_keys.rs).

import { shortcutLabel, type ShortcutId } from "./shortcuts";

// `taken`: kept from the browser, which has actions of its own for some keys (Ctrl+P prints).
export interface FrameKey { vk: number; char: string; ctrl: boolean; shift: boolean; alt: boolean; meta: boolean; repeat: boolean; taken: boolean }

const NAMES: Record<number, string> = {
  0x08: "Backspace", 0x09: "Tab", 0x0d: "Enter", 0x1b: "Escape", 0x21: "PageUp", 0x22: "PageDown", 0x23: "End", 0x24: "Home",
  0x25: "ArrowLeft", 0x26: "ArrowUp", 0x27: "ArrowRight", 0x28: "ArrowDown", 0x2d: "Insert", 0x2e: "Delete",
};

export function focusedPreview(): HTMLIFrameElement | null {
  const el = document.activeElement;
  return el instanceof HTMLIFrameElement && el.closest(".file-frame") ? el : null;
}

const isPdf = (frame: HTMLIFrameElement) => frame.src.startsWith("blob:");

// The keys that the browser must leave to the app while a preview has the focus. A PDF has its own
// search and can't be edited.
export function appKeysFor(pdf: boolean): string[] {
  const everywhere: ShortcutId[] = ["quickActions", "recentTab", "findFiles", "findFilesOutside", "searchText", "sketch", "addToPrompt"];
  const page: ShortcutId[] = ["toggleRendered", "findInFile", "editFile", "saveFile"];
  return [...everywhere, ...(pdf ? [] : page)].map(shortcutLabel).filter(Boolean);
}

export function watchPreviewKeys(tell: (keys: string[]) => void): () => void {
  const stop = onPreviewFocus(frame => tell(appKeysFor(isPdf(frame))));
  const back = () => tell([]);
  window.addEventListener("focus", back);
  return () => { stop(); window.removeEventListener("focus", back); back(); };
}

function keyOf({ vk, char, ctrl, alt }: FrameKey): { key: string; code: string } | null {
  const name = NAMES[vk] ?? (vk >= 0x70 && vk <= 0x87 ? `F${vk - 0x6f}` : null);
  if (name) return { key: name, code: name };
  // Ctrl+Alt is AltGr, which types.
  if (!char || (ctrl && alt)) return null;
  const own = String.fromCharCode(vk);
  return { key: char, code: /[0-9]/.test(own) ? `Digit${own}` : /[A-Z]/.test(own) ? `Key${own}` : "" };
}

// The page's listeners get the key as if it was pressed on the frame. The frame has had it too, unless it was taken.
export function pressInPreview(pressed: FrameKey): void {
  const frame = focusedPreview();
  const target = frame ?? (pressed.taken ? document.activeElement : null);
  const key = target && keyOf(pressed);
  if (!key) return;
  const event = new KeyboardEvent("keydown", { ...key, ctrlKey: pressed.ctrl, shiftKey: pressed.shift, altKey: pressed.alt, metaKey: pressed.meta, repeat: pressed.repeat, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  // The page has to see the key let go, and the frame would keep that too.
  if (frame && event.defaultPrevented && focusedPreview() === frame) frame.closest<HTMLElement>(".file-body")?.focus();
}

// A click in a frame gives the page no event but the loss of the focus.
export function onPreviewFocus(fn: (frame: HTMLIFrameElement) => void): () => void {
  let timer = 0;
  const onBlur = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { const frame = focusedPreview(); if (frame) fn(frame); });
  };
  window.addEventListener("blur", onBlur);
  return () => { window.clearTimeout(timer); window.removeEventListener("blur", onBlur); };
}
