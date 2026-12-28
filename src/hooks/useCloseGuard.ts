import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { CloseQuestion } from "../lib/closing";
import { allowUnload } from "./useNoReload";

// Holds the window open while `ask` has a question. Logging off and shutting down never come here.
export function useCloseGuard(ask: () => CloseQuestion | null) {
  const [question, setQuestion] = useState<CloseQuestion | null>(null);
  const latest = useRef(ask);
  latest.current = ask;
  const open = useRef(false);

  // Listens once: a close between two listeners would go through unasked.
  useEffect(() => {
    const win = getCurrentWindow();
    const unlisten = win.onCloseRequested(async (event) => {
      // First, and not awaited: it tells Rust that the page is not frozen (close_guard.rs).
      invoke("close_answered").catch(() => {});
      if (!open.current) {
        let next: CloseQuestion | null = null;
        // Never a window that cannot be closed.
        try { next = latest.current(); } catch (e) { console.error(e); }
        if (!next) return;
        open.current = true;
        setQuestion(next);
      }
      event.preventDefault();
      // A question behind a minimised window cannot be answered.
      try { await win.unminimize(); await win.show(); await win.setFocus(); } catch (_) {}
    });
    return () => { unlisten.then(stop => stop(), () => {}); };
  }, []);

  const cancel = useCallback(() => { open.current = false; setQuestion(null); }, []);
  const confirm = useCallback(() => {
    allowUnload(true);
    getCurrentWindow().destroy().catch(() => { allowUnload(false); cancel(); });
  }, [cancel]);
  return { question, confirm, cancel };
}
