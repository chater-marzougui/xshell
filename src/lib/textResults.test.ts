import { expect, test } from "vitest";
import { countMatches, mergeFiles, refreshDelay, sameResults, type FileMatches } from "./textResults";

const f = (rel: string, line = 1): FileMatches => ({ path: "/r/" + rel, rel, matches: [{ line, text: "x", ranges: [[0, 1]] }] });

test("batches arriving in any order are shown sorted", () => {
  expect(mergeFiles([f("b.ts"), f("D.ts")], [f("c.ts"), f("a.ts")]).map(x => x.rel)).toEqual(["a.ts", "b.ts", "c.ts", "D.ts"]);
});
test("files already shown keep their identity, so they do not re-render", () => {
  const b = f("b.ts");
  expect(mergeFiles([b], [f("a.ts")])[1]).toBe(b);
});
test("a refresh that found the same matches changes nothing", () => {
  expect(sameResults([f("a")], [f("a")])).toBe(true);
  expect(sameResults([f("a", 1)], [f("a", 2)])).toBe(false);
  expect(sameResults([f("a")], [f("a"), f("b")])).toBe(false);
});
test("refreshing stays under a tenth of the time, however slow the search", () => {
  expect(refreshDelay(10)).toBe(2000);
  expect(refreshDelay(5000)).toBe(50_000);
});
test("two matches on one line count as two", () => {
  const file = f("a");
  file.matches[0].ranges.push([2, 3]);
  expect(countMatches([file, f("b")])).toBe(3);
});
