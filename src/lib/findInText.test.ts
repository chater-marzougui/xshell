import { expect, test } from "vitest";
import { findInText, MAX_FIND_MATCHES } from "./findInText";

test("finds every match, ignoring case", () => {
  expect(findInText(["Foo foo", "", "xFOO"], "foo")).toEqual([{ line: 0, start: 0, end: 3 }, { line: 0, start: 4, end: 7 }, { line: 2, start: 1, end: 4 }]);
});
test("treats the query literally", () => {
  expect(findInText(["a.b axb"], "a.b")).toHaveLength(1);
  expect(findInText(["f(x)"], "(")).toHaveLength(1);
});
test("offsets stay right when lower-casing changes the length", () => {
  expect(findInText(["İ foo"], "foo")).toEqual([{ line: 0, start: 2, end: 5 }]);
});
test("an empty query matches nothing and huge results are capped", () => {
  expect(findInText(["abc"], "")).toEqual([]);
  expect(findInText(["a".repeat(MAX_FIND_MATCHES + 10)], "a")).toHaveLength(MAX_FIND_MATCHES);
});
