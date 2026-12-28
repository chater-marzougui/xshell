// Web pages and PDFs are shown in frames, which keep the keys and clicks they get from the page.
// On Windows the keys come back through Rust (frame_keys.rs).

export interface FrameKey { vk: number; char: string; ctrl: boolean; shift: boolean; alt: boolean; meta: boolean; repeat: boolean }

const NAMES: Record<number, string> = {
  0x08: "Backspace", 0x09: "Tab", 0x0d: "Enter", 0x1b: "Escape", 0x21: "PageUp", 0x22: "PageDown", 0x23: "End", 0x24: "Home",
  0x25: "ArrowLeft", 0x26: "ArrowUp", 0x27: "ArrowRight", 0x28: "ArrowDown", 0x2d: "Insert", 0x2e: "Delete",
};

export function focusedPreview(): HTMLIFrameElement | null {
  const el = document.activeElement;
  return el instanceof HTMLIFrameElement && el.closest(".file-frame") ? el : null;
}

function keyOf({ vk, char, ctrl, alt }: FrameKey): { key: string; code: string } | null {
  const name = NAMES[vk] ?? (vk >= 0x70 && vk <= 0x87 ? `F${vk - 0x6f}` : null);
  if (name) return { key: name, code: name };
  // Ctrl+Alt is AltGr, which types.
  if (!char || (ctrl && alt)) return null;
  const own = String.fromCharCode(vk);
  return { key: char, code: /[0-9]/.test(own) ? `Digit${own}` : /[A-Z]/.test(own) ? `Key${own}` : "" };
}

// The page's listeners get the key as if it was pressed on the frame. The frame has had it too.
export function pressInPreview(pressed: FrameKey): void {
  const frame = focusedPreview();
  const key = frame && keyOf(pressed);
  if (!key) return;
  const event = new KeyboardEvent("keydown", { ...key, ctrlKey: pressed.ctrl, shiftKey: pressed.shift, altKey: pressed.alt, metaKey: pressed.meta, repeat: pressed.repeat, bubbles: true, cancelable: true });
  frame.dispatchEvent(event);
  // The page has to see the key let go, and the frame would keep that too.
  if (event.defaultPrevented && focusedPreview() === frame) frame.closest<HTMLElement>(".file-body")?.focus();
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
