import { expect, test } from "vitest";
import { iconColor, lineColors, projectColor } from "./projectColor";

test("the same project has the same color, however its path is written", () => {
  expect(projectColor("C:\\Work\\shop")).toBe(projectColor("c:\\work\\SHOP"));
  expect(projectColor("C:\\Work\\shop")).toMatch(/^oklch\(65% 0\.14 \d+\)$/);
});

test("a chosen color wins", () => {
  expect(projectColor("C:\\Work\\shop", "#ff0000")).toBe("#ff0000");
});

test("similar paths get colors spread around the wheel", () => {
  const hues = Array.from({ length: 40 }, (_, i) => Number(projectColor(`C:\\Work\\app${i}`).match(/(\d+)\)$/)![1]));
  const sixths = new Set(hues.map(h => Math.floor(h / 60)));
  expect(sixths.size).toBe(6);
  expect(new Set(hues).size).toBeGreaterThan(30);
});

test("each project of a split group once, tabs without a project not at all", () => {
  const all = { "c:\\a": { color: "#111111", colorStrength: 15 }, "c:\\b": { color: "#222222" } };
  expect(lineColors(["C:\\a", undefined, "c:\\B", "c:\\A"], all)).toEqual([{ color: "#111111", strength: 15 }, { color: "#222222", strength: undefined }]);
  expect(lineColors([undefined], all)).toEqual([]);
});

test("an icon's color is softened towards the surface under it", () => {
  expect(iconColor("#ff0000")).toBe("color-mix(in oklab, #ff0000 var(--project-strength), var(--bg-elevated))");
  expect(iconColor("#ff0000", 15)).toBe("color-mix(in oklab, #ff0000 15%, var(--bg-elevated))");
  expect(iconColor(undefined)).toBeUndefined();
});
