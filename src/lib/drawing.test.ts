import { expect, test } from "vitest";
import { askToDraw, isAgentDrawing, parseDrawing, placeDrawing } from "./drawing";
import type { Shape } from "./sketch";

const box = { type: "rectangle", x: 0, y: 0, width: 10, height: 10, label: { text: "A" } };

test("Mermaid, with or without a code fence", () => {
  expect(parseDrawing("mmd", "graph TD\n A-->B")).toEqual({ mermaid: "graph TD\n A-->B" });
  expect(parseDrawing("mmd", "```mermaid\ngraph TD\n A-->B\n```\n")).toEqual({ mermaid: "graph TD\n A-->B" });
});
test("shapes as a list or inside an object, with or without a fence", () => {
  for (const text of [JSON.stringify([box]), JSON.stringify({ elements: [box] }), "```json\n" + JSON.stringify([box]) + "\n```"]) expect(parseDrawing("json", text)).toEqual({ skeletons: [box] });
});
test("a complete Excalidraw file keeps its details", () => {
  const scene = { type: "excalidraw", elements: [{ ...box, id: "x" }], files: {} };
  expect(parseDrawing("json", JSON.stringify(scene))).toEqual({ scene: { elements: scene.elements, files: {} } });
});
test("shapes the canvas does not know are left out", () => {
  expect(parseDrawing("json", JSON.stringify([box, { type: "hexagon" }, { type: "text" }, null, { type: "text", x: 1, y: 1, text: "hi" }]))).toEqual({ skeletons: [box, { type: "text", x: 1, y: 1, text: "hi" }] });
});
test("nothing to draw and broken files are errors", () => {
  for (const bad of ["{", "[]", "3", '[{"type":"hexagon"}]']) expect(() => parseDrawing("json", bad)).toThrow();
  expect(() => parseDrawing("mmd", "  ")).toThrow();
});

const shape = (id: string, x: number, y: number, more = {}): Shape => ({ id, type: "rectangle", x, y, width: 100, height: 50, ...more });
const at = (s: Shape[]) => s.map(({ id, x, y }) => [id, x, y]);

test("on an empty canvas a drawing stays where it is", () => {
  expect(at(placeDrawing([shape("old", 0, 0, { isDeleted: true })], [shape("a", 5, 6)]))).toEqual([["a", 5, 6]]);
});
test("next to the user's own shapes, not on top of them", () => {
  const [a, b] = placeDrawing([shape("mine", 200, 40)], [shape("a", 0, 0), shape("b", 0, 100)]);
  expect([a.x, a.y, b.y]).toEqual([380, 40, 140]);
});
test("a new version takes the place of the agent's previous one", () => {
  const first = placeDrawing([shape("mine", 0, 0)], [shape("a", 0, 0)]);
  expect(first.every(isAgentDrawing)).toBe(true);
  expect(at(placeDrawing([shape("mine", 0, 0), ...first], [shape("b", 50, 50)]))).toEqual([["b", 180, 0]]);
});

test("the request is one line and names both files", () => {
  const text = askToDraw("C:\\tmp\\x\\ab12");
  expect(text).not.toContain("\n");
  expect(text).toContain("C:\\tmp\\x\\ab12.mmd");
  expect(text).toContain("C:\\tmp\\x\\ab12.json");
  expect(text.endsWith("Draw: ")).toBe(true);
});
