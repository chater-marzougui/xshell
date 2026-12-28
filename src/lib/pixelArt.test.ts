import { expect, test } from "vitest";
import { SPRITES, spriteSheet } from "./pixelArt";

test("frames sit side by side in one image", () => {
  const svg = decodeURIComponent(spriteSheet({ colors: { a: "#f00" }, frames: [["a.", ".a"], ["..", "a."]] }).split(",")[1]);
  expect(svg).toContain('viewBox="0 0 4 2"');
  expect([...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(m => [m[1], m[2]].map(Number))).toEqual([[0, 0], [1, 1], [2, 1]]);
});
test("there are several animations to pick from", () => {
  expect(Object.keys(SPRITES)).toEqual(["flame", "pan", "potion", "rocket", "hammer", "cup", "kamehameha", "rasengan"]);
});
// The stylesheet plays 4 frames of 9 rows.
test.each(Object.entries(SPRITES))("%s has 4 different frames of one size, in known colours", (_name, { colors, frames }) => {
  const width = frames[0][0].length;
  expect(new Set(frames.map(f => f.join())).size).toBe(4);
  for (const frame of frames) {
    expect(frame).toHaveLength(9);
    for (const row of frame) expect(row).toMatch(new RegExp(`^[.${Object.keys(colors).join("")}]{${width}}$`));
  }
});
