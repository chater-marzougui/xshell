export interface Table { header: string[]; rows: string[][]; total: number }  // total = rows in the file

const MAX_ROWS = 2000;

// The separator used most in the first line, outside quotes: Excel in French writes semicolons.
function separatorOf(text: string): string {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && c in counts) counts[c]++;
  }
  return Object.keys(counts).reduce((best, c) => (counts[c] > counts[best] ? c : best));
}

export function parseCsv(source: string, path: string): Table {
  const text = source.replace(/^\uFEFF/, "");
  const separator = /\.tsv$/i.test(path) ? "\t" : separatorOf(text);
  const kept: string[][] = [];
  let count = 0, row: string[] = [], field = "", quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.length > 1 || field) { if (count++ <= MAX_ROWS) kept.push(row); }
    row = []; field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    }
    else if (c === '"' && !field) quoted = true;
    else if (c === separator) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; endRow(); }
    else field += c;
  }
  endRow();
  const [header = [], ...rows] = kept;
  return { header, rows, total: Math.max(0, count - 1) };
}
