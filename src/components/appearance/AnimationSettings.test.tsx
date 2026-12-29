// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const files = vi.hoisted(() => ({} as Record<string, string>));
const next = vi.hoisted(() => ({ n: 0, path: null as string | null, error: "" }));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string, args: any): Promise<any> => {
  if (cmd === "import_animation") {
    if (next.error) throw next.error;
    return `own${++next.n}.${args.path.split(".").pop()}`;
  }
  if (cmd === "read_animation") return files[args.file.split(".").pop()];
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => next.path) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(async () => ({ get: async () => undefined, set: async () => {} })) }));
vi.stubGlobal("Image", class {
  onload?: () => void; naturalWidth = 90; naturalHeight = 18;
  set src(_: string) { queueMicrotask(() => this.onload?.()); }
});
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { DEFAULTS, getAppearance, setAppearance } from "../../lib/appearance";
import { AnimationSettings } from "./AnimationSettings";

const roots: ReturnType<typeof createRoot>[] = [];
async function open() {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<AnimationSettings />));
  const at = <T extends HTMLElement = HTMLElement>(label: string) => host.querySelector<T>(`[aria-label="${label}"]`)!;
  const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent === text)!;
  const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); };
  const type = async (el: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const key = async (el: HTMLElement, k: string) => act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
  const add = async (path: string) => { next.path = path; await click(button("Add your own")); await act(async () => {}); };
  return { host, root, at, button, click, type, key, add };
}
const tiles = (host: HTMLElement) => [...host.querySelectorAll(".anim-tile")];
const own = () => getAppearance().customAnimations;

beforeEach(() => {
  setAppearance(DEFAULTS);
  Object.assign(files, { png: "data:image/png;x", gif: "data:image/gif;x", json: JSON.stringify({ colors: { r: "#f00" }, frames: [["r."], [".r"]] }) });
  next.error = ""; next.path = null; invoke.mockClear();
});
afterEach(async () => { await act(async () => { while (roots.length) roots.pop()!.unmount(); }); document.body.innerHTML = ""; });

test("shows every built-in one playing, to turn off and on", async () => {
  const { host, at, click } = await open();
  expect(host.querySelector(".settings-section-title")!.textContent).toBe("Working animations");
  expect(tiles(host)).toHaveLength(9);
  expect(host.querySelectorAll(".anim-tile img")).toHaveLength(9);
  const flame = at<HTMLInputElement>("Flame");
  expect(flame.checked).toBe(true);
  await click(flame);
  expect(getAppearance().animationsOff).toEqual(["flame"]);
  expect(flame.checked).toBe(false);
  await click(flame);
  expect(getAppearance().animationsOff).toEqual([]);
  expect(host.textContent).toContain("GIF, PNG, WebP, or a .json drawing. An agent can make one: ask it for the format in the README.");
});
test("the speed goes from half to double, and the tiles follow", async () => {
  const { host, at, type } = await open();
  const slider = at<HTMLInputElement>("Animation speed");
  expect([slider.type, slider.min, slider.max]).toEqual(["range", "0.5", "2"]);
  await type(slider, "2");
  expect(getAppearance().animationSpeed).toBe(2);
  expect(host.querySelector<HTMLElement>(".anim-tile img")!.style.animationDuration).toBe("0.32s");
});
test("a GIF is added under its file name, and nothing when the choice is cancelled", async () => {
  const { host, add } = await open();
  next.path = null;
  await add(null as any);
  expect(invoke).not.toHaveBeenCalledWith("import_animation", expect.anything());
  await add("C:\\art\\Nyan.gif");
  expect(own()).toEqual([{ id: expect.stringMatching(/^own/), name: "Nyan", file: expect.stringMatching(/\.gif$/), frames: 1 }]);
  expect(tiles(host)).toHaveLength(10);
});
test("a .json drawing keeps its number of frames", async () => {
  const { add } = await open();
  await add("/a/dot.json");
  expect(own()[0]).toMatchObject({ name: "dot", frames: 2 });
});
test("a PNG asks how many pictures it holds and a name", async () => {
  const { host, at, add, type, click, button } = await open();
  await add("/a/walk.png");
  expect(own()).toEqual([]);
  const count = at<HTMLInputElement>("Number of pictures");
  expect([count.value, count.min, count.max]).toEqual(["5", "1", "24"]);
  expect(at<HTMLInputElement>("Name").value).toBe("walk");
  const playing = () => host.querySelector<HTMLElement>(".anim-new img")!;
  expect(playing().style.width).toBe("500%");
  await type(count, "3");
  expect(playing().style.width).toBe("300%");
  await type(at<HTMLInputElement>("Name"), "Walker");
  await click(button("Add"));
  expect(own()).toEqual([expect.objectContaining({ name: "Walker", frames: 3 })]);
  expect(host.querySelector(".anim-new")).toBeNull();
});
test("Escape, Cancel and leaving drop the chosen PNG", async () => {
  const { host, at, add, key, click, button, root } = await open();
  const deleted = () => invoke.mock.calls.filter(c => c[0] === "delete_animation").length;
  await add("/a/walk.png");
  await key(at("Name"), "Escape");
  expect(host.querySelector(".anim-new")).toBeNull();
  expect(deleted()).toBe(1);
  await add("/a/walk.png");
  await click(button("Cancel"));
  expect(deleted()).toBe(2);
  await add("/a/walk.png");
  await act(async () => root.unmount());
  expect(deleted()).toBe(3);
  expect(own()).toEqual([]);
});
test("says why a file can't be added", async () => {
  const { host, add } = await open();
  next.error = "The file is larger than 2 MB";
  await add("/a/big.gif");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("The file is larger than 2 MB");
  next.error = "";
  files.json = "{}";
  await add("/a/bad.json");
  expect(host.querySelector("[role=alert]")!.textContent).toBe('"colors" is missing');
  expect(own()).toEqual([]);
});
test("own ones are renamed, turned off and deleted after asking", async () => {
  setAppearance({ customAnimations: [{ id: "c", name: "Cat", file: "c.gif", frames: 1 }], animationsOff: ["c"] });
  const { host, at, click, type, key, button } = await open();
  await click(at("Rename Cat"));
  await type(at<HTMLInputElement>("New name for Cat"), "Tom");
  await key(at("New name for Cat"), "Escape");
  expect(own()[0].name).toBe("Cat");
  await click(at("Rename Cat"));
  await type(at<HTMLInputElement>("New name for Cat"), "Tom");
  await key(at("New name for Cat"), "Enter");
  expect(own()[0].name).toBe("Tom");
  expect(document.activeElement).toBe(at("Rename Tom"));
  await click(at("Delete Tom"));
  expect(host.querySelector("[role=alertdialog]")!.textContent).toContain('Delete "Tom"?');
  await click(button("Cancel"));
  expect(own()).toHaveLength(1);
  await click(at("Delete Tom"));
  await click(button("Delete"));
  expect(own()).toEqual([]);
  expect(getAppearance().animationsOff).toEqual([]);
  expect(invoke).toHaveBeenCalledWith("delete_animation", { file: "c.gif" });
});
test("one whose file is gone says so and can be deleted", async () => {
  delete files.gif;
  invoke.mockImplementationOnce(async () => { throw "gone"; });
  setAppearance({ customAnimations: [{ id: "lost", name: "Lost", file: "lost.gif", frames: 1 }] });
  const { at, host } = await open();
  await act(async () => {});
  expect(tiles(host)[9].textContent).toContain("Can't read");
  expect(at("Delete Lost")).not.toBeNull();
});
