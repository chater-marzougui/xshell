import { useEffect, useId, useRef } from "react";

interface Props { title: string; lines?: string[]; confirm: string; cancel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }

// A yes or no question over everything. The safe answer has the focus, and is what Escape says.
export function ConfirmDialog({ title, lines = [], confirm, cancel = "Cancel", danger, onConfirm, onCancel }: Props) {
  const safe = useRef<HTMLButtonElement>(null);
  const latest = useRef(onCancel);
  latest.current = onCancel;
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    safe.current?.focus();
    // Capture: Escape answers this and nothing behind it.
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); latest.current(); } };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); before?.focus(); };
  }, []);

  return (
    <div className="settings-overlay confirm-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="settings-panel confirm-panel" role="alertdialog" aria-labelledby={titleId} aria-describedby={lines.length ? textId : undefined}>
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
