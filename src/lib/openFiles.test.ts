import { expect, test } from "vitest";
import { closeFile, NO_FILES, openFile } from "./openFiles";

const paths = (s: { files: { path: string }[] }) => s.files.map(f => f.path);

test("browsing with single clicks reuses one preview tab", () => {
  const s = openFile(openFile(NO_FILES, "a"), "b");
  expect(paths(s)).toEqual(["b"]);
  expect(s.active).toBe("b");
});
test("a kept file stays when another is opened", () => {
  const s = openFile(openFile(NO_FILES, "a", { keep: true }), "b");
  expect(s.files).toEqual([{ path: "a", preview: false }, { path: "b", preview: true }]);
});
test("keeping the preview does not duplicate it", () => {
  expect(openFile(openFile(NO_FILES, "a"), "a", { keep: true }).files).toEqual([{ path: "a", preview: false }]);
});
test("reopening a kept file only activates it", () => {
  const s = openFile(openFile(openFile(NO_FILES, "a", { keep: true }), "b"), "a");
  expect(paths(s)).toEqual(["a", "b"]);
  expect(s.active).toBe("a");
  expect(s.files[0].preview).toBe(false);
});
test("jumping to the same line twice scrolls again", () => {
  const one = openFile(NO_FILES, "a", { line: 5 }), two = openFile(one, "a", { line: 5 });
  expect(one.target?.line).toBe(5);
  expect(two.target).not.toEqual(one.target);
  expect(openFile(two, "a").target).toBeUndefined();
});
test("closing the active file shows its neighbour", () => {
  const s = ["a", "b", "c"].reduce((st, p) => openFile(st, p, { keep: true }), NO_FILES);
  expect(closeFile({ ...s, active: "b" }, "b").active).toBe("c");
  expect(closeFile(s, "c").active).toBe("b");
  expect(closeFile(s, "a").active).toBe("c");
  expect(closeFile(openFile(NO_FILES, "a"), "a")).toEqual(NO_FILES);
});
