// Repeated looks at files and git stop while the window is minimized: nobody sees the result.
// Not for what works in the background, like notifications and tab titles.
import { listen } from "@tauri-apps/api/event";

let minimized = false;
const waiting = new Set<() => void>();
const hidden = () => minimized || document.hidden;
const changed = () => { if (!hidden()) for (const back of [...waiting]) back(); };
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", changed);
  try { listen<boolean>("window-minimized", e => { minimized = e.payload; changed(); })?.catch(() => {}); } catch { /* outside the app */ }
}

// Like setInterval, with one run as soon as the window is back. Returns what stops it.
export function pollWhileShown(run: () => void, ms: number): () => void {
  let missed = false;
  const timer = setInterval(() => { if (hidden()) missed = true; else run(); }, ms);
  const back = () => { if (missed) { missed = false; run(); } };
  waiting.add(back);
  return () => { clearInterval(timer); waiting.delete(back); };
}
