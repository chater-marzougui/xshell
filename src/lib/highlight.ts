import hljs from "highlight.js/lib/common";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import powershell from "highlight.js/lib/languages/powershell";

hljs.registerLanguage("dart", dart);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("dos", dos);
hljs.registerLanguage("powershell", powershell);

// Colouring a file blocks the UI thread; past this it is shown plain.
const MAX_HIGHLIGHT_CHARS = 300_000;

// Map a file extension to a highlight.js language id (restricted to the common bundle).
// Returns null for unknown types, in which case the diff renders as plain text.
export function langForPath(path: string): string | null {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1).toLowerCase();
  const named = ({ dockerfile: "dockerfile", makefile: "makefile", ".bashrc": "bash", ".zshrc": "bash", ".profile": "bash" } as Record<string, string>)[name];
  if (named) return named;
  const ext = name.slice(name.lastIndexOf(".") + 1);
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    json: "json", css: "css", scss: "scss", less: "less",
    html: "xml", htm: "xml", xml: "xml", svg: "xml", vue: "xml",
    rs: "rust", py: "python", rb: "ruby", go: "go", java: "java",
    c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp",
    cs: "csharp", php: "php", swift: "swift", kt: "kotlin", sql: "sql",
    sh: "bash", bash: "bash", zsh: "bash", md: "markdown", markdown: "markdown",
    ps1: "powershell", psm1: "powershell", psd1: "powershell", bat: "dos", cmd: "dos", dart: "dart",
    lua: "lua", r: "r", graphql: "graphql", gql: "graphql", jsonc: "json", mk: "makefile", yml: "yaml", yaml: "yaml", toml: "ini", ini: "ini",
  };
  const lang = map[ext];
  return lang && hljs.getLanguage(lang) ? lang : null;
}

// Highlight a single diff line. Stateless per line — fine for code, occasional mis-coloring
// inside a multi-line string/comment is acceptable in a narrow diff. null → render plain.
export function highlightLine(text: string, lang: string | null): string | null {
  if (!lang || !text) return null;
  try { return hljs.highlight(text, { language: lang, ignoreIllegals: true }).value; } catch { return null; }
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Code in a document, by the language name written there. Always valid HTML.
export function highlightCode(code: string, name: string): string {
  if (!hljs.getLanguage(name) || code.length > MAX_HIGHLIGHT_CHARS) return escapeHtml(code);
  try { return hljs.highlight(code, { language: name, ignoreIllegals: true }).value; } catch { return escapeHtml(code); }
}

// Highlight a whole file and return one HTML string per line. A span that crosses a line break
// is closed and reopened, so every line is valid HTML by itself.
export function highlightLines(text: string, lang: string | null): string[] {
  const source = text.replace(/\r\n?/g, "\n");
  if (!lang || source.length > MAX_HIGHLIGHT_CHARS) return source.split("\n").map(escapeHtml);
  let html: string;
  try { html = hljs.highlight(source, { language: lang, ignoreIllegals: true }).value; } catch { return source.split("\n").map(escapeHtml); }
  const open: string[] = [];
  return html.split("\n").map(line => {
    const prefix = open.join("");
    for (const tag of line.match(/<span[^>]*>|<\/span>/g) ?? []) {
      if (tag === "</span>") open.pop(); else open.push(tag);
    }
    return prefix + line + "</span>".repeat(open.length);
  });
}

const CHUNK_LINES = 200;

// Rows for the viewer, grouped so the browser can skip whole off-screen chunks.
export function codeChunks(htmlLines: string[]): { html: string; lines: number }[] {
  const chunks = [];
  for (let i = 0; i < htmlLines.length; i += CHUNK_LINES) {
    const part = htmlLines.slice(i, i + CHUNK_LINES);
    chunks.push({ lines: part.length, html: part.map((h, k) => `<div class="code-line" data-n="${i + k + 1}">${h || "<br>"}</div>`).join("") });
  }
  return chunks;
}
