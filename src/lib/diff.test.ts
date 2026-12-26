import { expect, test } from "vitest";
import { hunkPatches, parseDiff } from "./diff";

const head = "diff --git a/x.ts b/x.ts\nindex 1..2 100644\n--- a/x.ts\n+++ b/x.ts\n";
const h1 = "@@ -1,2 +1,2 @@ fn\n-a\r\n+A\r\n b\n", h2 = "@@ -9,2 +9,3 @@\n c\n+@@ not a header\n d\n\\ No newline at end of file\n";

test("each patch is the file header plus one hunk, byte for byte", () => {
  expect(hunkPatches(head + h1 + h2)).toEqual([head + h1, head + h2]);
});
test("patches line up with the hunks shown", () => {
  expect(parseDiff(head + h1 + h2).filter(r => r.kind === "hunk").map(r => r.hunkNo)).toEqual([1, 2]);
});
test("removed lines that look like a header are kept", () => {
  const rows = parseDiff(head + "@@ -1,2 +1,1 @@\n--- comment\n keep\n");
  expect(rows.map(r => r.kind)).toEqual(["hunk", "del", "ctx"]);
});
test("Windows line endings are not shown", () => {
  expect(parseDiff(head + h1).find(r => r.kind === "add")?.text).toBe("A");
});
test("no hunks, no patches", () => {
  expect(hunkPatches("")).toEqual([]);
  expect(hunkPatches("Binary files a/x and b/x differ\n")).toEqual([]);
});
