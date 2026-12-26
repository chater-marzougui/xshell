import { formatPaths } from "./terminalPaths";

interface Target { root: string; agent?: string; isAgent: boolean; shellId?: string }

function relativeTo(root: string, path: string): string {
  const slashes = (p: string) => p.replace(/\\/g, "/");
  const base = slashes(root).replace(/\/+$/, "") + "/";
  return slashes(path).toLowerCase().startsWith(base.toLowerCase()) ? slashes(path).slice(base.length) : path;
}

// How to point the program in the terminal at some lines of a file.
export function promptRef(path: string, lines: { start: number; end: number } | null, { root, agent, isAgent, shellId }: Target): string {
  if (!isAgent) return formatPaths([path], { isAgent, shellId });
  const rel = relativeTo(root, path);
  const span = lines && (lines.end > lines.start ? `${lines.start}-${lines.end}` : `${lines.start}`);
  if (/\s/.test(rel)) return `"${rel}"${span ? `:${span}` : ""} `;
  // Claude attaches a mentioned file; for the others a plain reference is understood by all.
  if (agent === "claude") return `@${rel}${span ? `#L${span}` : ""} `;
  return `${rel}${span ? `:${span}` : ""} `;
}
