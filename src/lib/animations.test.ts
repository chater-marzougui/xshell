// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";

const files = vi.hoisted(() => ({} as Record<string, string>));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string, args: any): Promise<any> => {
  if (cmd === "import_animation") return "abc.png";
  if (cmd !== "read_animation") return undefined;
  if (args.file in files) return files[args.file];
  throw new Error("gone");
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(async () => ({ get: async () => undefined, set: async () => {} })) }));
// The size of a picture is in its data: "data:image/png;w=90;h=18". "broken" does not decode.
vi.stubGlobal("Image", class {
  onload?: () => void; onerror?: () => void; naturalWidth = 0; naturalHeight = 0;
  set src(src: string) {
    const [, w, h] = /w=(\d+);h=(\d+)/.exec(src) ?? [];
    this.naturalWidth = Number(w); this.naturalHeight = Number(h);
    queueMicrotask(() => (w ? this.onload : this.onerror)?.());
  }
});

import { setAppearance, DEFAULTS } from "./appearance";
import { BUILT_IN, drawnSize, guessFrames, importAnimation, loadPicture, pictureOf, speedOf } from "./animations";

beforeEach(() => { for (const k in files) delete files[k]; invoke.mockClear(); setAppearance(DEFAULTS); });

test("the built-in ones are 18 px high, 2 px a pixel", () => {
  expect(BUILT_IN.map(a => a.name).slice(0, 2)).toEqual(["Flame", "Pan"]);
  expect(BUILT_IN.find(a => a.id === "pan")!.picture).toMatchObject({ width: 20, height: 18, frames: 4 });
});
test("drawn 18 px high and at most 40 px wide, keeping proportions", () => {
  expect(drawnSize(36, 36)).toEqual({ width: 18, height: 18 });
  expect(drawnSize(400, 100)).toEqual({ width: 40, height: 10 });
});
test("guesses the number of pictures when the width divides evenly", () => {
  expect(guessFrames(90, 18)).toBe(5);
  expect(guessFrames(91, 18)).toBe(1);
  expect(guessFrames(10, 18)).toBe(1);
  expect(guessFrames(2500, 100)).toBe(1); // 25 is more than there can be
});
test("the speed stays between half and double", () => {
  expect([speedOf(1.5), speedOf(0), speedOf(99), speedOf(NaN)]).toEqual([1.5, 0.5, 2, 1]);
});
test("a .json drawing becomes a picture with its own number of frames", async () => {
  files["a.json"] = JSON.stringify({ colors: { r: "#f00" }, frames: [["rr"], ["r."], [".r"]] });
  await expect(loadPicture("a.json")).resolves.toMatchObject({ src: expect.stringMatching(/^data:image\/svg\+xml,/), w: 2, h: 1, frames: 3 });
});
test("a picture that does not decode, or is not there, is refused", async () => {
  files["b.png"] = "data:image/png;base64,broken";
  await expect(loadPicture("b.png")).rejects.toThrow();
  await expect(loadPicture("nothing.gif")).rejects.toThrow();
});
test("own animations are loaded when the settings arrive", async () => {
  files["c.png"] = "data:image/png;w=72;h=18";
  const own = { id: "c", name: "Cat", file: "c.png", frames: 4 };
  expect(pictureOf(own)).toBeUndefined();
  setAppearance({ customAnimations: [own, { id: "d", name: "Gone", file: "d.gif", frames: 1 }] });
  await vi.waitFor(() => expect(pictureOf(own)).toMatchObject({ width: 18, height: 18, frames: 4, pixelated: true }));
  await vi.waitFor(() => expect(pictureOf({ ...own, file: "d.gif" })).toBeNull());
});
test("importing gives the file, a name from the path and the size", async () => {
  files["abc.png"] = "data:image/png;w=90;h=18";
  await expect(importAnimation("C:\\art\\Dancing cat.png")).resolves.toMatchObject({ id: "abc", file: "abc.png", name: "Dancing cat", info: { w: 90, h: 18 } });
  expect(invoke).toHaveBeenCalledWith("import_animation", { path: "C:\\art\\Dancing cat.png" });
});
test("an import that can't be shown is removed again", async () => {
  files["abc.png"] = "data:image/png;base64,broken";
  await expect(importAnimation("/x/y.png")).rejects.toThrow();
  expect(invoke).toHaveBeenCalledWith("delete_animation", { file: "abc.png" });
});
