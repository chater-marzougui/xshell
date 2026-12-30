// Tabs that stand together in the tab bar under one label, which folds them. (`Group` is a split view.)
import type { Tab } from "../types";

export interface Bundle { id: string; name: string; color: string; folded?: boolean; team?: { hidden?: boolean } }
type Entry = { kind: "group"; id: string } | { kind: "tab"; id: string; tab: Tab };

// White text reads on all of them.
export const COLORS = ["#b4552f", "#2f6fb3", "#2e7d4f", "#8a4fae", "#a8436b", "#8a6a14"];
export const nextColor = (bundles: Bundle[]) => COLORS.find(c => !bundles.some(b => b.color === c)) ?? COLORS[bundles.length % COLORS.length];
export const colorAfter = (color: string) => COLORS[(COLORS.indexOf(color) + 1) % COLORS.length];

export function bundleOf(entry: Entry, tabs: Tab[], bundles: Bundle[]): string | undefined {
  const id = entry.kind === "group" ? tabs.find(t => t.groupId === entry.id)?.bundleId : entry.tab.pinned ? undefined : entry.tab.bundleId;
  return bundles.some(b => b.id === id) ? id : undefined;
}

type Of<T> = (entry: T) => string | undefined;

// The entries of a bundle stand together, where its first one is.
export function gathered<T extends Entry>(entries: T[], of: Of<T>): T[] {
  const seen = new Set<string>();
  return entries.flatMap(e => {
    const id = of(e);
    if (!id) return [e];
    if (seen.has(id)) return [];
    seen.add(id);
    return entries.filter(o => of(o) === id);
  });
}

// The bundle of an entry that was dragged to where it is in `next`: inside another bundle it joins
// that one; away from its own it leaves it.
export function bundleAfterMove<T extends Entry>(next: T[], moved: T, of: Of<T>): string | undefined {
  const at = next.indexOf(moved), own = of(moved);
  const [left, right] = [next[at - 1], next[at + 1]].map(e => e && of(e));
  if (left && left === right) return left;
  const alone = !next.some(e => e !== moved && of(e) === own);
  return own && (alone || left === own || right === own) ? own : undefined;
}

// `entryId`: of a tab, or of a split view with all its tabs.
export const putIn = (tabs: Tab[], entryId: string, bundleId: string | undefined): Tab[] =>
  tabs.map(t => t.id === entryId || t.groupId === entryId ? { ...t, bundleId, ...(t.leads && t.bundleId !== bundleId && { leads: undefined }) } : t);

export function used(bundles: Bundle[], tabs: Tab[]): Bundle[] {
  const left = bundles.filter(b => tabs.some(t => t.bundleId === b.id));
  return left.length === bundles.length ? bundles : left;
}

// The tabs `ids` in that order, in the places they have now.
export function inOrder(tabs: Tab[], ids: string[]): Tab[] {
  const next = ids.flatMap(id => tabs.find(t => t.id === id) ?? []);
  const moving = new Set(next.map(t => t.id));
  return tabs.map(t => moving.has(t.id) ? next.shift()! : t);
}

// The entries of the tab bar in the pieces that are moved as one: a bundle, or an entry alone.
export function blocks<T extends Entry>(entries: T[], of: Of<T>): T[][] {
  const out: T[][] = [];
  entries.forEach((e, i) => { if (i && of(e) && of(e) === of(entries[i - 1])) out[out.length - 1].push(e); else out.push([e]); });
  return out;
}

// Only this tab leads the team; without one, none does.
export const withLeader = (tabs: Tab[], bundleId: string, tabId?: string): Tab[] =>
  tabs.map(t => t.bundleId === bundleId && !!t.leads !== (t.id === tabId) ? { ...t, leads: t.id === tabId || undefined } : t);
