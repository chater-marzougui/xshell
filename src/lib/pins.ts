import type { Tab } from "../types";

type Entry = { kind: "group" } | { kind: "tab"; tab: Tab };

const isPinned = (e: Entry) => e.kind === "tab" && !!e.tab.pinned;

export function pinnedFirst<T extends Entry>(entries: T[]): T[] {
  return [...entries.filter(isPinned), ...entries.filter(e => !isPinned(e))];
}

// Tabs to open again at the next start: chats that were used, and shells the user pinned.
export function isRestorable(tab: Tab): boolean {
  return tab.shellMode === "raw" ? !!tab.pinned : !!(tab.sessionId && tab.projectPath);
}

// A restart never runs a command by itself.
export const restored = ({ runOnStart: _, startNow: __, asleep: ___, naps: ____, ...tab }: Tab): Tab => tab;
