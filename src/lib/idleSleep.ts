import type { Tab } from "../types";

export interface SleepSettings { on: boolean; minutes: number; pinned: boolean; keep: number }
export const DEFAULT_SLEEP: SleepSettings = { on: true, minutes: 60, pinned: true, keep: 1 };
export const MIN_MINUTES = 5, MAX_MINUTES = 7 * 24 * 60;

export interface Now { visible: string[]; status: Record<string, string>; reporting: Set<string>; busy: string[]; running: (id: string) => boolean; unsent: (id: string) => boolean; unsaved: (id: string) => boolean }

const whole = (value: unknown, least: number, most: number, otherwise: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(least, Math.round(value))) : otherwise;

export function sleepSettings(saved: unknown): SleepSettings {
  const { on, minutes, pinned, keep } = (saved && typeof saved === "object" ? saved : {}) as Partial<Record<keyof SleepSettings, unknown>>;
  return {
    on: typeof on === "boolean" ? on : DEFAULT_SLEEP.on,
    minutes: whole(minutes, MIN_MINUTES, MAX_MINUTES, DEFAULT_SLEEP.minutes),
    pinned: typeof pinned === "boolean" ? pinned : DEFAULT_SLEEP.pinned,
    keep: whole(keep, 0, 20, DEFAULT_SLEEP.keep),
  };
}

// A chat that can be resumed.
export const canSleep = (tab: Tab): boolean => tab.type === "terminal" && tab.shellMode !== "raw" && !!tab.sessionId && !!tab.projectPath && !tab.asleep;

// Its agent runs, does nothing, and can go on with the same chat later.
export function isQuiet(tab: Tab, now: Now): boolean {
  if (!canSleep(tab) || tab.leads || tab.source || tab.staysAwake) return false;
  const tellsNothing = tab.agent === "cursor" || tab.agent === "antigravity";
  const status = now.status[tab.id];
  return !now.visible.includes(tab.id) && now.running(tab.id) && status !== "working" && status !== "waiting" && !now.busy.includes(tab.id)
    && (tellsNothing || now.reporting.has(tab.id)) && !now.unsent(tab.id) && !now.unsaved(tab.id);
}

// `quietSince`: the quiet tabs, and since when. The ones used last can be kept awake.
export function dueToSleep(tabs: Tab[], quietSince: Map<string, number>, { on, minutes, pinned, keep }: SleepSettings, at: number): Tab[] {
  if (!on) return [];
  const quiet = tabs.filter(t => quietSince.has(t.id));
  const kept = new Set([...quiet].sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0)).slice(0, keep));
  return quiet.filter(t => !kept.has(t) && (pinned || !t.pinned) && at - quietSince.get(t.id)! >= minutes * 60_000);
}
