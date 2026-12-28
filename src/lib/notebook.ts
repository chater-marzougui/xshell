// Jupyter notebooks (nbformat 4).

export type Output =
  | { kind: "text" | "error" | "markdown"; text: string }
  | { kind: "image"; src: string }
  | { kind: "html"; html: string; text: string };  // text = shown when nothing of the HTML may stay
export interface Cell { kind: "markdown" | "code" | "raw"; source: string; count: number | null; outputs: Output[] }
export interface Notebook { language: string; cells: Cell[] }

const joined = (v: unknown): string => (Array.isArray(v) ? v.filter(s => typeof s === "string").join("") : typeof v === "string" ? v : "");
const plain = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

function outputOf(raw: any): Output | null {
  if (raw?.output_type === "stream") return { kind: "text", text: plain(joined(raw.text)) };
  if (raw?.output_type === "error") {
    const trace = Array.isArray(raw.traceback) ? raw.traceback.join("\n") : "";
    return { kind: "error", text: plain(trace || `${raw.ename}: ${raw.evalue}`) };
  }
  const data = raw?.data;
  if (!data) return null;
  for (const type of ["image/png", "image/jpeg"]) {
    if (data[type]) return { kind: "image", src: `data:${type};base64,${joined(data[type]).replace(/\s/g, "")}` };
  }
  const text = plain(joined(data["text/plain"]));
  if (data["text/html"]) return { kind: "html", html: joined(data["text/html"]), text };
  if (data["text/markdown"]) return { kind: "markdown", text: joined(data["text/markdown"]) };
  return text ? { kind: "text", text } : null;
}

export function parseNotebook(text: string): Notebook {
  const book = JSON.parse(text);
  if (!Array.isArray(book?.cells)) throw new Error("Not a notebook");
  const language = book.metadata?.language_info?.name ?? book.metadata?.kernelspec?.language;
  return {
    language: typeof language === "string" ? language.toLowerCase() : "python",
    cells: book.cells.filter((c: any) => c && typeof c === "object").map((c: any): Cell => ({
      kind: c.cell_type === "markdown" || c.cell_type === "code" ? c.cell_type : "raw",
      source: joined(c.source),
      count: typeof c.execution_count === "number" ? c.execution_count : null,
      outputs: Array.isArray(c.outputs) ? c.outputs.map(outputOf).filter((o: Output | null) => o !== null) : [],
    })),
  };
}
