// What one step of indentation is in a text: a tab, or the fewest spaces a line starts with.
export function indentOf(text: string): string {
  let spaces = 8;
  for (const [start] of text.matchAll(/^(?:\t| {2,8}(?=[^ *]))/gm)) {
    if (start === "\t") return "\t";
    spaces = Math.min(spaces, start.length);
    if (spaces === 2) break;
  }
  return " ".repeat(spaces === 8 ? 2 : spaces);
}
