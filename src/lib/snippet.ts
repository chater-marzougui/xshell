const MAX_BEFORE_MATCH = 20;

// Where to start showing a matching line so that the match is visible in a narrow list:
// without indentation, and without most of the text in front of a late match.
export function snippetStart(text: string, matchStart: number): number {
  const indent = Math.min(text.length - text.trimStart().length, matchStart);
  if (matchStart - indent <= MAX_BEFORE_MATCH) return indent;
  const from = matchStart - MAX_BEFORE_MATCH;
  const space = text.slice(from, matchStart).search(/\s\S/);
  if (space >= 0) return from + space + 1;
  const splitsPair = /[\uDC00-\uDFFF]/.test(text[from]);
  return splitsPair ? from + 1 : from;
}
