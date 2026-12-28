import { useEffect, useRef, useState } from "react";
import { isRecording } from "../lib/shortcuts";
import { tabSlot } from "../lib/tabNames";

const HINT_DELAY_MS = 350;

// Alt+1 to 9 (Command on a Mac) go to a tab. Returns whether to show the numbers, which is while
// the key is held a little.
export function useTabShortcuts(ids: string[], onSelect: (id: string) => void, isMac: boolean) {
  const [hint, setHint] = useState(false);
  const latest = useRef({ ids, onSelect });
  latest.current = { ids, onSelect };
  useEffect(() => {
    const modifier = isMac ? "Meta" : "Alt";
    let timer = 0;
    const hide = () => { window.clearTimeout(timer); setHint(false); };
    const down = (e: KeyboardEvent) => {
      // The settings are waiting for new keys, and say no to these themselves.
      if (isRecording()) return;
      if (e.key === modifier) {
        if (e.repeat || e.ctrlKey || e.shiftKey) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setHint(true), HINT_DELAY_MS);
        return;
      }
      const slot = tabSlot(e, isMac);
      if (slot === null) { hide(); return; }
      // Kept from the terminal, also without such a tab: shells take Alt and a digit as a command.
      e.preventDefault();
      e.stopPropagation();
      const id = latest.current.ids[slot];
      if (id && !e.repeat) latest.current.onSelect(id);
    };
    const up = (e: KeyboardEvent) => { if (e.key === modifier) hide(); };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", hide);
    window.addEventListener("pointerdown", hide, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("pointerdown", hide, true);
    };
  }, [isMac]);
  return hint;
}
