import { expect, test } from "vitest";
import { closeFile, fileKey, NO_FILES, openFile, renameFile } from "./openFiles";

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
test("a file and its changes are separate tabs", () => {
  const s = openFile(openFile(NO_FILES, "a", { keep: true }), "a", { diff: "unstaged" });
  expect(s.files).toHaveLength(2);
  expect(s.active).toBe(fileKey(s.files[1]));
  expect(closeFile(s, s.active!).active).toBe("a");
  expect(openFile(s, "a", { diff: "staged" }).files.map(f => f.diff)).toEqual([undefined, "staged"]);
});
test("a renamed sketch keeps its tab", () => {
  const s = openFile(openFile(NO_FILES, "a", { keep: true, sketch: true }), "b", { keep: true });
  expect(s.files[0].sketch).toBe(true);
  expect(renameFile(s, "a", "c").files.map(f => f.path)).toEqual(["c", "b"]);
  expect(renameFile(s, "a", "c").active).toBe("b");
  expect(renameFile(openFile(s, "a", { sketch: true }), "a", "c").active).toBe("c");
});

test("changes to the same path in two repositories are two tabs", () => {
  let s = openFile(NO_FILES, "README.md", { diff: "unstaged", repo: "/p/web", keep: true });
  s = openFile(s, "README.md", { diff: "unstaged", repo: "/p/api", keep: true });
  expect(s.files.map(f => f.repo)).toEqual(["/p/web", "/p/api"]);
  expect(s.active).toBe(fileKey(s.files[1]));
});

test("a web page that is shown to the user is drawn, also when its text was open", () => {
  const s = openFile(openFile(NO_FILES, "a.html"), "a.html", { keep: true, rendered: true });
  expect(s.files).toEqual([{ path: "a.html", preview: false, rendered: true }]);
});
