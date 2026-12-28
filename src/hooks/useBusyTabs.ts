import { useCallback, useEffect, useRef, useState } from "react";
import type { Tab } from "../types";
import type { TabStatus } from "../lib/tabStatus";
import { busyTabs, outputExpiry } from "../lib/busyTabs";

// The tabs whose agent works, as of this render. Output renders the app only when it makes a tab busy.
export function useBusyTabs(tabs: Tab[], status: Record<string, TabStatus>) {
  const lastOutput = useRef<Record<string, number>>({});
  const [tick, setTick] = useState(0);
  const busy = busyTabs(tabs, status, lastOutput.current, Date.now());
  const latest = useRef({ tabs, status });
  latest.current = { tabs, status };

  const reportOutput = useCallback((tabId: string) => {
    const { tabs, status } = latest.current;
    const now = Date.now();
    const isBusy = () => busyTabs(tabs, status, lastOutput.current, now).some(t => t.id === tabId);
    const wasBusy = isBusy();
    lastOutput.current[tabId] = now;
    if (!wasBusy && isBusy()) setTick(n => n + 1);
  }, []);

  // Silence raises no event, so look again when the first tab would stop counting. No timer otherwise.
  const expiry = outputExpiry(busy, lastOutput.current);
  useEffect(() => {
    if (expiry === null) return;
    const timer = setTimeout(() => setTick(n => n + 1), Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [expiry, tick]);

  return { busy, reportOutput };
}
