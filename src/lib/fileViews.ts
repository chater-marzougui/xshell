// Which files have a rendered view, and what a relative address in one points to.

export type Rendering = "markdown" | "html" | "svg" | "csv" | "mermaid" | "notebook" | "pdf" | "image";

const BY_EXTENSION = new Map<string, Rendering>(Object.entries({
  md: "markdown", markdown: "markdown", html: "html", htm: "html", svg: "svg", csv: "csv", tsv: "csv", mmd: "mermaid", mermaid: "mermaid", ipynb: "notebook", pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", ico: "image",
}));

export function renderingFor(path: string): Rendering | null {
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase();
  return BY_EXTENSION.get(ext ?? "") ?? null;
}

export const hasSource = (r: Rendering): boolean => r !== "pdf" && r !== "image";

export function startsRendered(path: string): boolean {
  const rendering = renderingFor(path);
  return rendering !== null && rendering !== "html" && rendering !== "mermaid";
}

// The file a relative address in `file` means; "/" is the project, as on GitHub. Null for the rest.
// Never a path to another machine: reading one makes Windows sign in there.
export function resolveAddress(address: string, file: string, root: string): string | null {
  if (/^([a-z][a-z0-9+.-]*:|[\\/]{2}|#|$)/i.test(address)) return null;
  let path = address.replace(/[?#].*$/s, "");
  try { path = decodeURIComponent(path); } catch { /* a bare % */ }
  const base = (/^[\\/]/.test(address) ? root : file).split(/[\\/]/);
  if (!/^[\\/]/.test(address)) base.pop();
  const parts = base.filter((part, i) => part || i < 2);
  // The drive, "/", or the machine and its share.
  const fixed = parts[0] === "" && parts[1] === "" ? 4 : 1;
  for (const part of path.split(/[\\/]/)) {
    if (part === "..") { if (parts.length > fixed) parts.pop(); }
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join(file.includes("\\") ? "\\" : "/");
}
