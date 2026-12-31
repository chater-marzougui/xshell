import type { Tab } from "../types";

// A file an agent shows with `xshell-show` (src-tauri/src/show.rs).
export interface ShownFile { tab: string | null; cwd: string; path: string }

const parts = (path: string) => path.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();

// Claude Code and opencode say which tab they are in. For the rest it is the innermost project the
// command ran in, and there the open tab, else a Codex chat, else a shell.
export function tabToShowIn(tabs: Tab[], active: string | null, { tab, cwd }: ShownFile): string | null {
  const able = tabs.filter(t => t.type === "terminal" && t.projectPath);
  if (tab) return able.find(t => t.id === tab)?.id ?? null;
  const at = `${parts(cwd)}/`;
  const isShell = (t: Tab) => t.shellMode === "raw";
  const rank = (t: Tab) => parts(t.projectPath!).length * 4 + (t.id === active ? 2 : 0) + (isShell(t) ? 0 : 1);
  return able.filter(t => (t.agent === "codex" || isShell(t)) && at.startsWith(`${parts(t.projectPath!)}/`))
    .sort((a, b) => rank(b) - rank(a))[0]?.id ?? null;
}
