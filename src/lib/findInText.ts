export interface TextMatch { line: number; start: number; end: number } // line is 0-based

export const MAX_FIND_MATCHES = 5000;

export function findInText(lines: string[], query: string): TextMatch[] {
  const matches: TextMatch[] = [];
  if (!query) return matches;
  // A regex keeps offsets in the original text, which lower-casing both sides would not.
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (let line = 0; line < lines.length; line++) {
    for (const m of lines[line].matchAll(re)) {
      matches.push({ line, start: m.index, end: m.index + m[0].length });
      if (matches.length >= MAX_FIND_MATCHES) return matches;
    }
  }
  return matches;
}
