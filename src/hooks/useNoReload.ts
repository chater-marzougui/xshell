import { useEffect } from "react";
import { subscribe, unsaved } from "../lib/drafts";

let leaving = false;
// Around closing on purpose: the user was asked already.
export const allowUnload = (on: boolean) => { leaving = on; };

// Drafts live in the page, so a reload would lose them. F5 and Ctrl+R do nothing; a reload from inside
// a frame or the browser's menu can't be stopped here, and there the browser asks.
export function useNoReload() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) && unsaved().length) e.preventDefault();
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (!leaving) e.preventDefault(); };
    const update = () => { if (unsaved().length) window.addEventListener("beforeunload", onUnload); else window.removeEventListener("beforeunload", onUnload); };
    update();
    const stop = subscribe(update);
    window.addEventListener("keydown", onKey);
    return () => { stop(); window.removeEventListener("keydown", onKey); window.removeEventListener("beforeunload", onUnload); };
  }, []);
}
