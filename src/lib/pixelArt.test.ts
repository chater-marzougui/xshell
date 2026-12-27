import { expect, test } from "vitest";
import { FLAME, spriteSheet } from "./pixelArt";

test("frames sit side by side in one image", () => {
  const svg = decodeURIComponent(spriteSheet([["a.", ".a"], ["..", "a."]], { a: "#f00" }).split(",")[1]);
  expect(svg).toContain('viewBox="0 0 4 2"');
  expect([...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(m => [m[1], m[2]].map(Number))).toEqual([[0, 0], [1, 1], [2, 1]]);
});
test("every flame frame has the same size and only known colours", () => {
  for (const frame of FLAME.frames) {
    expect(frame).toHaveLength(FLAME.height);
    for (const row of frame) expect(row).toMatch(new RegExp(`^[.${Object.keys(FLAME.colors).join("")}]{${FLAME.width}}$`));
  }
});
