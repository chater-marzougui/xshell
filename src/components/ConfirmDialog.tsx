import { useEffect, useId, useRef } from "react";
import { takeKeys } from "../lib/modalKeys";

interface Props { title: string; lines?: string[]; confirm: string; cancel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }

// A yes or no question over everything. The safe answer has the focus, and is what Escape says.
export function ConfirmDialog({ title, lines = [], confirm, cancel = "Cancel", danger, onConfirm, onCancel }: Props) {
  const safe = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef(onCancel);
  latest.current = onCancel;
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    safe.current?.focus();
    const release = takeKeys(e => {
      if (e.altKey && e.key === "F4") return; // still closes the window
      const buttons = [...panel.current!.querySelectorAll("button")];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      // Enter and Space press the button that has the focus.
      if (at >= 0 && (e.key === "Enter" || e.key === " ") && !e.ctrlKey && !e.altKey && !e.metaKey) return;
      e.preventDefault();
      if (e.key === "Escape") latest.current();
      else if (e.key === "Tab" && !e.ctrlKey && !e.altKey) buttons[(at + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
    });
    return () => { release(); before?.focus(); };
  }, []);

  return (
    <div className="settings-overlay confirm-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={panel} className="settings-panel confirm-panel" role="alertdialog" aria-labelledby={titleId} aria-describedby={lines.length ? textId : undefined}>
        <div className="settings-header" id={titleId}>{title}</div>
        {lines.length > 0 && <div className="settings-body confirm-lines" id={textId}>{lines.map((line, i) => <div key={i}>{line}</div>)}</div>}
        <div className="settings-footer">
          <button ref={safe} className="btn" onClick={onCancel}>{cancel}</button>
          <button className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
