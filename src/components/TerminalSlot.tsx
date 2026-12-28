import { useLayoutEffect, useRef } from "react";
import { moveInto } from "../lib/moveKeeping";

// Where a terminal's stable DOM host is shown (App.tsx makes the hosts). A slot that goes puts its
// host in the parking area first: taken off the page with the slot, its previews would load again.
export function TerminalSlot({ tabId }: { tabId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current!;
    const parking = document.querySelector("[data-terminal-parking]");
    const parked = parking?.querySelector(`:scope > [data-terminal-host="${CSS.escape(tabId)}"]`);
    if (parked) moveInto(slot, parked);
    return () => { if (parking?.isConnected) for (const host of [...slot.children]) moveInto(parking, host); };
  }, [tabId]);
  return <div ref={ref} className="terminal-slot" data-terminal-slot={tabId} />;
}
