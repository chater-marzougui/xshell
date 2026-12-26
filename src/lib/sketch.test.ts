import { expect, test } from "vitest";
import { exportSize, imageFileName, isImagePath, shapesToSend, type Shape } from "./sketch";

const shape = (id: string, x: number, more: Partial<Shape> = {}): Shape => ({ id, type: "rectangle", x, y: 0, width: 10, height: 10, ...more });
const sent = (shapes: Shape[], ...selected: string[]) => shapesToSend(shapes, Object.fromEntries(selected.map(s => [s, true]))).map(s => s.id);

test("without a selection everything visible is sent", () => {
  expect(sent([shape("a", 0), shape("b", 50), shape("gone", 0, { isDeleted: true })])).toEqual(["a", "b"]);
});
test("a selection sends only that part, with the text inside it", () => {
  expect(sent([shape("a", 0), shape("label", 2, { type: "text", containerId: "a" }), shape("b", 50)], "a")).toEqual(["a", "label"]);
});
test("a selected frame brings its content", () => {
  expect(sent([shape("in", 0, { frameId: "f" }), shape("label", 0, { type: "text", containerId: "in" }), shape("f", 0, { type: "frame" }), shape("b", 50)], "f")).toEqual(["in", "label", "f"]);
});
test("marks on a screenshot are sent with the screenshot", () => {
  const picture = shape("img", 0, { type: "image", width: 100, height: 100 });
  expect(sent([picture, shape("circle", 20), shape("far", 500)], "circle")).toEqual(["img", "circle"]);
  // Drawn right to left: the width is negative.
  expect(sent([picture, shape("arrow", 120, { type: "arrow", width: -50 })], "arrow")).toEqual(["img", "arrow"]);
  expect(sent([picture, shape("far", 500)], "far")).toEqual(["far"]);
});
test("ids left over from deleted shapes count as no selection", () => {
  expect(sent([shape("a", 0), shape("gone", 0, { isDeleted: true })], "gone")).toEqual(["a"]);
});

test("small sketches are sharpened, large ones capped", () => {
  expect(exportSize(400, 300)).toEqual({ width: 800, height: 600, scale: 2 });
  expect(exportSize(4000, 1000)).toEqual({ width: 2000, height: 500, scale: 0.5 });
});

test("the image is named after the sketch, without spaces", () => {
  expect(imageFileName("C:\\data\\login flow.excalidraw")).toBe("login-flow.png");
  expect(imageFileName("/data/图.excalidraw")).toBe("sketch.png");
});
test("image files are recognised", () => {
  expect(["a.PNG", "b.jpeg", "c.svg", "d.txt", "png"].map(isImagePath)).toEqual([true, true, true, false, false]);
});
