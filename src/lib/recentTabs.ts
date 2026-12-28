import { collectLeafIds } from "../layout";
import type { Group } from "../types";

export type RecentEntry = { kind: "tab"; id: string } | { kind: "group"; id: string; group: Group };

// Entry ids, most recently used first. The one on screen leads, even before its time is written.
export function recentEntries(entries: RecentEntry[], lastActiveAt: (tabId: string) => number, activeId: string): string[] {
  const time = (e: RecentEntry) => e.id === activeId ? Infinity
    : e.kind === "tab" ? lastActiveAt(e.id) : Math.max(...collectLeafIds(e.group.layout).map(lastActiveAt));
  return entries.map(e => ({ id: e.id, at: time(e) })).sort((a, b) => b.at - a.at).map(e => e.id);
}
