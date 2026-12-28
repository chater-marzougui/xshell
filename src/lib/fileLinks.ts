import type { IBufferCell, IBufferRange, ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import { openLinkOnModifier } from "./createTerminal";

export interface FileLink { start: number; end: number; path: string; line?: number }

// A folder or file name; `(group)` and `[id]` are folder names in web frameworks.
const NAME = String.raw`(?:\([\w-]+\)(?=[\\/])|(?:\[[\w.-]+\]|[\p{L}\p{N}_@.+\-~$])+)`;
const PATH = new RegExp(String.raw`(?:[A-Za-z]:[\\/]|[\\/])?${NAME}(?:[\\/]${NAME})*`, "gu");
// Quoted paths may contain spaces; a separator in the first word tells them from quoted prose.
const QUOTED = /(["'`])((?:[A-Za-z]:)?[^\s"'`<>|*?:]*[\\/][^"'`<>|*?:]* [^"'`<>|*?:]*\.\w{1,10})\1/g;
const LINE = /^(?::(\d+)(?::\d+)?|\((\d+)(?:,\s*\d+)?\)|#L(\d+)(?:-L?\d+)?|["'`]?, line (\d+))/;
const WEB_ADDRESS = /\b[a-z][\w+.-]*:\/\/\S+/gi;

// Everything that looks like a file path. Callers check which ones exist.
export function findFileLinks(text: string): FileLink[] {
  const links: FileLink[] = [];
  const blank = (s: string) => " ".repeat(s.length);
  const add = (start: number, path: string, end: number) => {
    const m = LINE.exec(text.slice(end));
    const line = m?.slice(1).find(Boolean);
    links.push({ start, end: end + (m?.[0].length ?? 0), path, ...(line && { line: Number(line) }) });
  };
  let rest = text.replace(WEB_ADDRESS, blank);
  rest = rest.replace(QUOTED, (all, _q, path: string, at: number) => { add(at + 1, path, at + all.length); return blank(all); });
  for (const m of rest.matchAll(PATH)) {
    const lead = m[0].startsWith("@") ? 1 : 0; // agents write mentions as @path
    const path = m[0].slice(lead).replace(/\.+$/, "");
    if (!/[\\/][^\\/]/.test(path) && !/[^.]\.[A-Za-z]\w{0,9}$/.test(path)) continue;
    add(m.index + lead, path, m.index + lead + path.length);
  }
  return links.sort((a, b) => a.start - b.start);
}

interface Options {
  hover?: () => void;
  leave?: () => void;
  resolve: (paths: string[]) => Promise<(string | null)[]>;
  open: (path: string, line?: number) => void;
}

const MAX_LINKS_PER_LINE = 30;

export function fileLinkProvider(term: Terminal, { resolve, open, hover, leave }: Options): ILinkProvider {
  // The text of the line around row `y` (0-based), rejoined where the terminal wrapped it, and the
  // cell each UTF-16 unit came from.
  const readLine = (y: number) => {
    const buffer = term.buffer.active;
    let top = y;
    while (top > 0 && buffer.getLine(top)?.isWrapped) top--;
    let text = "";
    const cells: { x: number; y: number }[] = [];
    let cell: IBufferCell | undefined;
    for (let row = top; row === top || buffer.getLine(row)?.isWrapped; row++) {
      const line = buffer.getLine(row);
      if (!line) break;
      for (let x = 0; x < line.length; x++) {
        cell = line.getCell(x, cell);
        if (!cell || cell.getWidth() === 0) continue;
        const chars = cell.getChars() || " ";
        text += chars;
        for (let i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: row + 1 });
      }
    }
    return { text, cells };
  };
  return {
    provideLinks(y, done) {
      const { text, cells } = readLine(y - 1);
      const found = findFileLinks(text).slice(0, MAX_LINKS_PER_LINE);
      if (found.length === 0) { done(undefined); return; }
      resolve(found.map(l => l.path)).then(paths => {
        const links: ILink[] = [];
        found.forEach((l, i) => {
          const path = paths[i];
          if (!path) return;
          const range: IBufferRange = { start: cells[l.start], end: cells[l.end - 1] };
          links.push({ range, text: text.slice(l.start, l.end), activate: openLinkOnModifier(() => open(path, l.line)), hover, leave });
        });
        done(links.length ? links : undefined);
      }, () => done(undefined));
    },
  };
}

// file:///C:/a%20b.ts -> C:/a b.ts. Null for anything that is not a local file.
export function fileUrlPath(url: string): string | null {
  try {
    const { protocol, host, pathname } = new URL(url);
    if (protocol !== "file:" || (host && host !== "localhost")) return null;
    return decodeURIComponent(pathname).replace(/^\/([A-Za-z]:)/, "$1");
  } catch { return null; }
}
