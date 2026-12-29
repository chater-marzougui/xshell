// How the user made the app look. One object under `appearance` in settings.json, read by the
// components that need it (useAppearance) without going through App.
import { useSyncExternalStore } from "react";
import { load } from "@tauri-apps/plugin-store";
import type { CustomAnimation } from "./animations";
import type { Theme } from "./themes";

export interface Appearance {
  themeId: string;
  // With `followSystem`, Windows decides which of these two is on, and `themeId` is not used.
  followSystem: boolean;
  lightThemeId: string;
  darkThemeId: string;
  accent: string | null; // #rrggbb in place of the theme's own
  customThemes: Theme[];
  font: string | null; // id from lib/fonts.ts; null = automatic
  animationsOff: string[]; // ids of animations not to play
  animationSpeed: number; // 1 = as drawn
  customAnimations: CustomAnimation[];
  projectLine: boolean; // project color on tabs
  projectStrength: number; // of project colors, in percent
  agentsCanChange: boolean; // all of this and the projects; agents can't switch it
}

export const DEFAULTS: Appearance = {
  themeId: "dark", followSystem: false, lightThemeId: "light", darkThemeId: "dark", accent: null, customThemes: [],
  font: null, animationsOff: [], animationSpeed: 1, customAnimations: [], projectLine: true, projectStrength: 40, agentsCanChange: false,
};

let current = DEFAULTS;
const listeners = new Set<() => void>();
const put = (next: Appearance) => { current = next; listeners.forEach(fn => fn()); };

export const getAppearance = (): Appearance => current;
export function subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const useAppearance = (): Appearance => useSyncExternalStore(subscribe, getAppearance);

// Takes what was stored, which may be anything: a value of another type than the default is ignored.
export function readAppearance(stored: unknown): Appearance {
  const from = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const ok = (key: keyof Appearance) => {
    const value = from[key], fallback = DEFAULTS[key];
    if (fallback === null) return value === null || typeof value === "string";
    return Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback;
  };
  return Object.fromEntries((Object.keys(DEFAULTS) as (keyof Appearance)[]).map(key => [key, ok(key) ? from[key] : DEFAULTS[key]])) as unknown as Appearance;
}

export async function loadAppearance(): Promise<void> {
  try {
    const store = await load("settings.json", { defaults: {}, autoSave: true });
    const stored = await store.get<unknown>("appearance");
    // Before there were more themes, `theme` was "light" or "dark".
    put(readAppearance(stored ?? { themeId: await store.get<string>("theme") }));
  } catch (_) {}
}

export function setAppearance(change: Partial<Appearance>): void {
  put({ ...current, ...change });
  load("settings.json", { defaults: {}, autoSave: true }).then(store => store.set("appearance", current)).catch(() => {});
}
