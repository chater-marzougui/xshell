import { expect, test } from "vitest";
import { badgeText, waitingCount } from "./badge";

test("counts the tabs that wait or finished unseen", () => {
  expect(waitingCount({}, [])).toBe(0);
  expect(waitingCount({ a: "waiting", b: "done", c: "working" }, ["a", "b", "c"])).toBe(2);
});

test("a closed tab no longer counts, though its status is still there", () => {
  expect(waitingCount({ a: "done", b: "waiting" }, ["b"])).toBe(1);
  expect(waitingCount({ a: "done" }, [])).toBe(0);
});

test("the number on the icon", () => {
  expect(badgeText(0)).toBe("");
  expect(badgeText(3)).toBe("3");
  expect(badgeText(9)).toBe("9");
  expect(badgeText(12)).toBe("9+");
});
