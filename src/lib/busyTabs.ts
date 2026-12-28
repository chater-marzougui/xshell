import type { Tab } from "../types";
import type { TabStatus } from "./tabStatus";

// Cursor and Antigravity report no status: printing is the only sign that they work.
export const OUTPUT_COUNTS_MS = 60_000;
const REPORT_EVERY_MS = 5_000;

const goesByOutput = (tab: Tab) => tab.shellMode !== "raw" && (tab.agent === "cursor" || tab.agent === "antigravity");

/** The tabs whose agent works. */
export function busyTabs(tabs: Tab[], status: Record<string, TabStatus>, lastOutput: Record<string, number>, now: number): Tab[] {
  return tabs.filter(t => {
    if (t.shellMode === "raw" || status[t.id] === "waiting") return false;
    if (goesByOutput(t)) return now - (lastOutput[t.id] ?? -Infinity) < OUTPUT_COUNTS_MS;
    return status[t.id] === "working";
  });
}

/** When the first of these busy tabs stops being busy unless it prints again. */
export function outputExpiry(busy: Tab[], lastOutput: Record<string, number>): number | null {
  const times = busy.filter(goesByOutput).map(t => lastOutput[t.id] + OUTPUT_COUNTS_MS);
  return times.length ? Math.min(...times) : null;
}

// One per terminal. Output comes many times a second; the app only needs to hear now and then.
export function outputReporter() {
  let last = -Infinity;
  return (tab: Tab, report: (tabId: string) => void, now = Date.now()) => {
    if (!goesByOutput(tab) || now - last < REPORT_EVERY_MS) return;
    last = now;
    report(tab.id);
  };
}
