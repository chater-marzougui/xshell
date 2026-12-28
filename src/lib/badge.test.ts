import { expect, test } from "vitest";
import { badgeText, waitingCount } from "./badge";

test("counts the tabs that wait or finished unseen", () => {
  expect(waitingCount({})).toBe(0);
  expect(waitingCount({ a: "waiting", b: "done", c: "working" })).toBe(2);
});

test("the number on the icon", () => {
  expect(badgeText(0)).toBe("");
  expect(badgeText(3)).toBe("3");
  expect(badgeText(9)).toBe("9");
  expect(badgeText(12)).toBe("9+");
});
