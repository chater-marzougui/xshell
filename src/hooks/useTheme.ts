import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useAppearance } from "../lib/appearance";
import { activeTheme, cssVars, type Theme, type ThemeKind } from "../lib/themes";

const windowsDark = () => window.matchMedia("(prefers-color-scheme: dark)");
const followWindows = (fn: () => void) => { const media = windowsDark(); media.addEventListener("change", fn); return () => media.removeEventListener("change", fn); };

// A theme while it is being made: shown everywhere, saved nowhere.
let preview: Theme | null = null;
const listeners = new Set<() => void>();
export const setPreview = (theme: Theme | null) => { preview = theme; listeners.forEach(fn => fn()); };
const onPreview = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function useActiveTheme(): { theme: Theme; accent: string | null } {
  const appearance = useAppearance();
  const dark = useSyncExternalStore(followWindows, () => windowsDark().matches);
  const draft = useSyncExternalStore(onPreview, () => preview);
  return useMemo(() => draft ? { theme: draft, accent: null } : { theme: activeTheme(appearance, dark), accent: appearance.accent }, [appearance, dark, draft]);
}

// Puts the colors on <html>. For App, once.
export function useApplyTheme(): ThemeKind {
  const { theme, accent } = useActiveTheme();
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.dataset.theme = theme.kind;
    for (const [name, value] of Object.entries(cssVars(theme, accent))) html.style.setProperty(name, value);
  }, [theme, accent]);
  return theme.kind;
}
