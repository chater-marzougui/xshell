import { useEffect } from "react";
import { unsaved } from "../lib/drafts";

// F5 and Ctrl+R reload the page, and drafts live in the page.
export function useNoReload() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) && unsaved().length) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
