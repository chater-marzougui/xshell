import { useEffect, useRef, useState } from "react";
import { Server, X } from "lucide-react";
import { describeLeftover, type Leftover } from "../lib/leftovers";
import type { useLeftovers } from "../hooks/useLeftovers";

type State = ReturnType<typeof useLeftovers>;

function Row({ item, onStop, children }: { item: Leftover; onStop: (tab: string) => Promise<void>; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const { what, where } = describeLeftover(item);
  return (
    <div className="leftover-row">
      <div className="leftover-text">
        <span className="leftover-what">{what}</span>
        {where && <span className="leftover-where" title={item.folder}>{where}</span>}
      </div>
      {children}
      <button className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); await onStop(item.tab); setBusy(false); }}>{busy ? "Stopping…" : "Stop"}</button>
    </div>
  );
}

// Asks about programs that a tab left running when it was closed.
export function LeftoverQuestion({ asking, error, keep, end }: State) {
  if (!asking.length) return null;
  return (
    <div className="leftover-question" role="alertdialog" aria-label="Still running after the tab was closed">
      <div className="leftover-title">Still running after you closed the tab</div>
      {asking.map(l => <Row key={l.tab} item={l} onStop={end}><button className="btn" onClick={() => keep(l.tab)}>Keep running</button></Row>)}
      {error && <div className="leftover-error">{error}</div>}
    </div>
  );
}

// Tab bar button with the programs of closed tabs. Not there when there are none.
export function LeftoverButton({ left, error, refresh, end }: State) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);
  if (!left.length) return null;
  const label = `${left.length} still running from closed tabs`;
  return (
    <div className="leftover-anchor" ref={ref}>
      <button className={`tb-settings-btn ${open ? "active" : ""}`} title={label} aria-label={label} onClick={() => { setOpen(o => !o); refresh(); }}>
        <Server size={14} />
        <span className="tb-settings-badge leftover-count">{left.length}</span>
      </button>
      {open && (
        <div className="leftover-list">
          <div className="leftover-title">Still running from closed tabs<button className="leftover-close" aria-label="Close" onClick={() => setOpen(false)}><X size={12} /></button></div>
          {left.map(l => <Row key={l.tab} item={l} onStop={end} />)}
          {error && <div className="leftover-error">{error}</div>}
        </div>
      )}
    </div>
  );
}
