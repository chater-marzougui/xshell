import { expect, test } from "vitest";
import { snippetStart } from "./snippet";

test("indentation is dropped", () => expect(snippetStart("    return x", 11)).toBe(4));
test("a match inside the indentation is kept whole", () => expect(snippetStart("    x", 1)).toBe(1));
test("a match far into the line stays in view, cut at a word", () => {
  const text = "  const label = `count ${n}`; // needle";
  const start = snippetStart(text, text.indexOf("needle"));
  expect(text.slice(start)).toBe("= `count ${n}`; // needle");
});
test("one long word is still cut near the match, never inside an emoji", () => {
  const text = "😀".repeat(40) + "hit";
  const start = snippetStart(text, 80);
  expect(80 - start).toBeLessThanOrEqual(20);
  expect(text.codePointAt(start)).toBe(0x1f600);
});
