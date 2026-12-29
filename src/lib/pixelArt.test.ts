import { expect, test } from "vitest";
import { parseDrawing, SPRITES, spriteSheet } from "./pixelArt";

test("frames sit side by side in one image", () => {
  const svg = decodeURIComponent(spriteSheet({ colors: { a: "#f00" }, frames: [["a.", ".a"], ["..", "a."]] }).split(",")[1]);
  expect(svg).toContain('viewBox="0 0 4 2"');
  expect([...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(m => [m[1], m[2]].map(Number))).toEqual([[0, 0], [1, 1], [2, 1]]);
});
test("there are several animations to pick from", () => {
  expect(Object.keys(SPRITES)).toEqual(["flame", "pan", "potion", "rocket", "hammer", "cup", "kamehameha", "rasengan", "bars"]);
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

const drawing = (more: object = {}) => JSON.stringify({ colors: { r: "#ff0000", g: "#0f0" }, frames: [["r.", ".g"]], ...more });

test("reads a drawing of any size", () => {
  expect(parseDrawing(drawing()).frames).toEqual([["r.", ".g"]]);
  const big = parseDrawing(drawing({ frames: Array(24).fill(Array(32).fill("r".repeat(64))) }));
  expect(decodeURIComponent(spriteSheet(big))).toContain('viewBox="0 0 1536 32"');
});
test.each([
  ["not JSON", "{"],
  ["not an object", "[]"],
  ["no frames", drawing({ frames: [] })],
  ["25 frames", drawing({ frames: Array(25).fill(["r"]) })],
  ["33 rows", drawing({ frames: [Array(33).fill("r")] })],
  ["65 columns", drawing({ frames: [["r".repeat(65)]] })],
  ["an empty row", drawing({ frames: [[""]] })],
  ["rows of two sizes", drawing({ frames: [["r.", "r"]] })],
  ["frames of two heights", drawing({ frames: [["r"], ["r", "r"]] })],
  ["frames of two widths", drawing({ frames: [["r"], ["rr"]] })],
  ["a row that is no text", drawing({ frames: [[["r"]]] })],
  ["a pixel without a color", drawing({ frames: [["x"]] })],
  ["a named color", drawing({ colors: { r: "red" } })],
  ["a color with markup", drawing({ colors: { r: '#ff0000"/><script>' } })],
  ["a color that is no text", drawing({ colors: { r: 1 } })],
  ["a long color name", drawing({ colors: { rr: "#000000" } })],
  ["a color for the empty pixel", drawing({ colors: { ".": "#000000" } })],
])("refuses %s", (_what, text) => {
  expect(() => parseDrawing(text)).toThrow();
});
