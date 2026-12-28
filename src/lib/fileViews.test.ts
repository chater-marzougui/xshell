import { expect, test } from "vitest";
import { hasSource, renderingFor, resolveAddress, startsRendered } from "./fileViews";

test.each([
  ["C:\\p\\README.md", "markdown", true], ["/p/a.MARKDOWN", "markdown", true],
  ["a.html", "html", false], ["a.HTM", "html", false],
  ["logo.svg", "svg", true], ["a.csv", "csv", true], ["a.tsv", "csv", true],
  ["a.mmd", "mermaid", false], ["a.mermaid", "mermaid", false],
  ["a.ipynb", "notebook", true], ["a.pdf", "pdf", true],
  ["a.png", "image", true], ["a.JPEG", "image", true], ["a.ico", "image", true],
  ["a.ts", null, false], ["md", null, false], ["C:\\a.md\\file", null, false], ["a.md.bak", null, false],
])("%s is shown as %s", (path, rendering, rendered) => {
  expect(renderingFor(path)).toBe(rendering);
  expect(startsRendered(path)).toBe(rendered);
});

test("only a PDF and a picture have no source", () => {
  expect((["markdown", "html", "svg", "csv", "mermaid", "notebook", "pdf", "image"] as const).filter(r => !hasSource(r))).toEqual(["pdf", "image"]);
});

test.each([
  ["img/a.png", "C:\\p\\docs\\img\\a.png"], ["./a%20b%C3%A9.md#part", "C:\\p\\docs\\a bé.md"], ["../x.png?raw=true", "C:\\p\\x.png"],
  ["/assets/a.png", "C:\\p\\assets\\a.png"], ["../../../../a.md", "C:\\a.md"], ["100%.md", "C:\\p\\docs\\100%.md"],
])("%s next to a file is %s", (address, path) => {
  expect(resolveAddress(address, "C:\\p\\docs\\README.md", "C:\\p")).toBe(path);
});

test("on other systems and network folders the start of the path stays", () => {
  expect(resolveAddress("../a.md", "/home/me/p/docs/b.md", "/home/me/p")).toBe("/home/me/p/a.md");
  expect(resolveAddress("../../../a.md", "\\\\srv\\share\\d\\b.md", "\\\\srv\\share\\d")).toBe("\\\\srv\\share\\a.md");
});

// A path to another machine would make Windows sign in there.
test.each(["https://a.b/c.png", "mailto:a@b.c", "data:image/png;base64,AA", "//evil/share/a.png", "\\\\evil\\share\\a.png", "/\\evil/a", "C:\\Windows\\a.txt", "#part", ""])("%s is not a file of the project", address => {
  expect(resolveAddress(address, "C:\\p\\README.md", "C:\\p")).toBeNull();
});
test("an encoded path to another machine stays inside", () => {
  expect(resolveAddress("%5C%5Cevil%5Cshare%5Ca.png", "C:\\p\\README.md", "C:\\p")).toBe("C:\\p\\evil\\share\\a.png");
});
