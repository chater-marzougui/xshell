// The color of a project: the one chosen for it, else one made from its path, which stays the same.
import type { ProjectSettings } from "../types";
import { getAppearance, subscribe } from "./appearance";

// A hash of the path, mixed once more so paths that differ in one letter land far apart. Same
// lightness and chroma for all, so every hue reads in dark and light themes.
export function projectColor(path: string, chosen?: string): string {
  if (chosen) return chosen;
  let hash = 0x811c9dc5;
  for (const char of path.toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash ^= hash >>> 13;
  return `oklch(65% 0.14 ${(hash >>> 0) % 360})`;
}

// One color for each project among the paths.
export function lineColors(paths: (string | undefined)[], all: Record<string, ProjectSettings>): { color: string; strength?: number }[] {
  const keys = new Set(paths.flatMap(path => path ? [path.toLowerCase()] : []));
  return [...keys].map(key => ({ color: projectColor(key, all[key]?.color), strength: all[key]?.colorStrength }));
}

// How strong they are shown is one setting, which a project can replace, so full colors don't shout.
export const STRENGTH = { min: 10, max: 100 };
export const iconColor = (chosen: string | undefined, strength?: number) => chosen && `color-mix(in oklab, ${chosen} ${strength === undefined ? "var(--project-strength)" : `${strength}%`}, var(--bg-elevated))`;
function showStrength() {
  const strength = Math.min(STRENGTH.max, Math.max(STRENGTH.min, getAppearance().projectStrength));
  document.documentElement.style.setProperty("--project-strength", `${strength}%`);
}
if (typeof document !== "undefined") { subscribe(showStrength); showStrength(); }
