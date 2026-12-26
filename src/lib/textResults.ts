export interface LineMatch { line: number; text: string; ranges: [number, number][] }
export interface FileMatches { path: string; rel: string; matches: LineMatch[] }

const byName = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;

// Results stream in as they are found; the list stays sorted while it grows.
export function mergeFiles(prev: FileMatches[], batch: FileMatches[]): FileMatches[] {
  return [...prev, ...batch].sort((a, b) => byName(a.rel, b.rel));
}

export function sameResults(a: FileMatches[], b: FileMatches[]): boolean {
  return a.length === b.length && a.every((f, i) => f.path === b[i].path && f.matches.length === b[i].matches.length
    && f.matches.every((m, k) => m.line === b[i].matches[k].line && m.text === b[i].matches[k].text));
}

const MIN_REFRESH_MS = 2000;

// How long to wait before searching again to pick up changed files.
export function refreshDelay(searchMs: number): number {
  return Math.max(MIN_REFRESH_MS, searchMs * 10);
}

export function countMatches(files: FileMatches[]): number {
  return files.reduce((n, f) => f.matches.reduce((k, m) => k + m.ranges.length, n), 0);
}
