import { describe, expect, test } from "vitest";
import { codeChunks, highlightLines, langForPath } from "./highlight";

const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

test("a comment spanning lines stays coloured on each line", () => {
  const lines = highlightLines("/* a\n b */\nlet x = 1;", "javascript");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toBe('<span class="hljs-comment">/* a</span>');
  expect(lines[1]).toBe('<span class="hljs-comment"> b */</span>');
});
test("nested spans are closed and reopened at each line break", () => {
  for (const line of highlightLines("const a = `x ${\n  b + 1\n} y`;", "javascript")) {
    expect(line.match(/<span/g)?.length ?? 0).toBe(line.match(/<\/span>/g)?.length ?? 0);
  }
});
test("file content is never treated as HTML", () => {
  for (const lang of ["xml", null]) {
    const [line] = highlightLines('<img src=x onerror="alert(1)">', lang);
    expect(line).not.toContain("<img");
    expect(plain(line)).toBe('<img src=x onerror="alert(1)">');
  }
});
test("Windows line endings leave no stray characters", () => {
  expect(highlightLines("a\r\nb\r\n", null)).toEqual(["a", "b", ""]);
});
test("very large files skip colouring but keep their text", () => {
  expect(highlightLines("let x;\n".repeat(60_000), "javascript")[0]).toBe("let x;");
});
describe("language by file name", () => {
  test.each([["a.tsx", "typescript"], ["run.ps1", "powershell"], ["main.dart", "dart"], ["Dockerfile", "dockerfile"], ["C:\\p\\Makefile", "makefile"], ["build.bat", "dos"], ["lib.rs", "rust"], [".bashrc", "bash"], ["LICENSE", null]])("%s", (name, lang) => {
    expect(langForPath(name)).toBe(lang);
  });
});

test("rows are numbered across chunks", () => {
  const chunks = codeChunks(Array.from({ length: 201 }, () => "x"));
  expect(chunks.map(c => c.lines)).toEqual([200, 1]);
  expect(chunks[1].html).toBe('<div class="code-line" data-n="201">x</div>');
});
test("a blank line has content, or copying would drop it", () => {
  expect(codeChunks([""])[0].html).toBe('<div class="code-line" data-n="1"><br></div>');
});
