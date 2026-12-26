import { expect, test } from "vitest";
import { promptRef } from "./promptRef";

const root = "C:\\dev\\app";
const claude = { root, agent: "claude", isAgent: true }, codex = { root, agent: "codex", isAgent: true };

test("Claude gets its own file mention", () => {
  expect(promptRef("C:\\dev\\app\\src\\a.ts", { start: 10, end: 20 }, claude)).toBe("@src/a.ts#L10-20 ");
  expect(promptRef("C:\\dev\\app\\src\\a.ts", { start: 10, end: 10 }, claude)).toBe("@src/a.ts#L10 ");
  expect(promptRef("C:\\dev\\app\\src\\a.ts", null, claude)).toBe("@src/a.ts ");
});
test("other agents get path:lines", () => {
  expect(promptRef("c:\\Dev\\app\\src\\a.ts", { start: 10, end: 20 }, codex)).toBe("src/a.ts:10-20 ");
});
test("paths with spaces are quoted for every agent", () => {
  for (const t of [claude, codex]) expect(promptRef("C:\\dev\\app\\my file.ts", { start: 1, end: 2 }, t)).toBe('"my file.ts":1-2 ');
});
test("files outside the project, or in a folder with a similar name, keep the full path", () => {
  expect(promptRef("C:\\dev\\app2\\a.ts", null, codex)).toBe("C:\\dev\\app2\\a.ts ");
});
test("shells get a quoted path without lines", () => {
  expect(promptRef("C:\\dev\\app\\a.ts", { start: 1, end: 2 }, { root, isAgent: false, shellId: "gitbash" })).toBe("'C:\\dev\\app\\a.ts' ");
});
test("slash direction does not matter: git prints forward slashes on Windows", () => {
  expect(promptRef("C:/dev/app/src/a.ts", null, claude)).toBe("@src/a.ts ");
});
