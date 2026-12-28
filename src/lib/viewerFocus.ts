import { onPreviewFocus } from "./previewFrame";

// Whether the focus was last in the files beside the terminal. A tab that comes back gives it to the
// terminal otherwise, and what is typed next would go to the agent. Not looked up when the tab is
// hidden: the focus is gone by then.
export function rememberFocus(tab: HTMLElement) {
  let last: HTMLElement | null = null;
  const note = (el: HTMLElement) => { if (tab.contains(el)) last = el.closest(".file-body") ? el : null; };
  const onFocus = (e: FocusEvent) => note(e.target as HTMLElement);
  tab.addEventListener("focusin", onFocus);
  const stopFrames = onPreviewFocus(frame => note(frame.closest<HTMLElement>(".file-body") ?? frame));

  const toViewer = (): boolean => {
    if (!last) return false;
    // What had it may be gone, with the editor closed for example.
    for (const el of [last, ...tab.querySelectorAll<HTMLElement>(".file-body")]) {
      if (!el.isConnected || el.style.display === "none") continue;
      el.focus();
      if (document.activeElement === el) return true;
    }
    return false;
  };
  return {
    // `active` = the pane in use, when several come back together.
    giveBack(active: boolean, toTerminal: () => void) {
      if (active ? toViewer() : document.activeElement?.closest(".file-body")) return;
      toTerminal();
    },
    stop() { tab.removeEventListener("focusin", onFocus); stopFrames(); },
  };
}
