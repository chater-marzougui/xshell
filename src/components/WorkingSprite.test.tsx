// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (_cmd: string, args: any) => {
  if (args.file === "cat.gif") return "data:image/gif;cat";
  throw new Error("gone");
}) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(async () => ({ get: async () => undefined, set: async () => {} })) }));
vi.stubGlobal("Image", class {
  onload?: () => void; naturalWidth = 36; naturalHeight = 36;
  set src(_: string) { queueMicrotask(() => this.onload?.()); }
});
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { DEFAULTS, setAppearance } from "../lib/appearance";
import { BUILT_IN } from "../lib/animations";
import { AnimationPicture, WorkingSprite } from "./WorkingSprite";

const off = (...keep: string[]) => BUILT_IN.map(a => a.id).filter(id => !keep.includes(id));
const srcOf = (id: string) => BUILT_IN.find(a => a.id === id)!.picture.src;
function show(node = <WorkingSprite />) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(node));
  return { host, root, img: () => host.querySelector("img"), dot: () => host.querySelector(".tab-sprite-dot") };
}
const set = (change: Parameters<typeof setAppearance>[0]) => act(() => setAppearance(change));
beforeEach(() => setAppearance(DEFAULTS));
afterEach(() => { document.body.innerHTML = ""; });

test("plays one of those that are on, a round in 0.64 s", () => {
  setAppearance({ animationsOff: off("cup") });
  const { img, host } = show();
  expect(img()!.getAttribute("src")).toBe(srcOf("cup"));
  expect(img()!.style.width).toBe("400%");
  expect(img()!.style.animationDuration).toBe("0.64s");
  expect(img()!.style.animationTimingFunction).toBe("steps(4)");
  expect(host.querySelector<HTMLElement>(".tab-sprite")!.style.width).toBe("20px");
});
test("keeps its animation until that one is turned off, and follows the speed at once", () => {
  setAppearance({ animationsOff: off("cup") });
  const { img } = show();
  set({ animationsOff: [] , animationSpeed: 2 });
  expect(img()!.getAttribute("src")).toBe(srcOf("cup"));
  expect(img()!.style.animationDuration).toBe("0.32s");
  set({ animationsOff: off("flame") });
  expect(img()!.getAttribute("src")).toBe(srcOf("flame"));
});
test("with all of them off a dot shows the work", () => {
  setAppearance({ animationsOff: off() });
  const { img, dot } = show();
  expect(img()).toBeNull();
  expect(dot()).not.toBeNull();
  set({ animationsOff: off("pan") });
  expect(dot()).toBeNull();
  expect(img()!.getAttribute("src")).toBe(srcOf("pan"));
});
test("plays own pictures, and skips those that are missing or break", async () => {
  set({ animationsOff: off(), customAnimations: [{ id: "gone", name: "Gone", file: "gone.png", frames: 1 }, { id: "cat", name: "Cat", file: "cat.gif", frames: 1 }] });
  const { img, dot } = show();
  await act(async () => {});
  expect(img()!.getAttribute("src")).toBe("data:image/gif;cat");
  expect(img()!.style.animation).toContain("none");
  act(() => { img()!.dispatchEvent(new Event("error")); });
  expect(img()).toBeNull();
  expect(dot()).not.toBeNull();
});
test("where motion is reduced a moving picture is replaced by its first frame", () => {
  const { host } = show(<AnimationPicture picture={{ src: "a.gif", still: "still.png", width: 18, height: 18, frames: 1, pixelated: false }} speed={1} />);
  const source = host.querySelector("source")!;
  expect(source.getAttribute("media")).toBe("(prefers-reduced-motion: reduce)");
  expect(source.getAttribute("srcset")).toBe("still.png");
});
test("one run of an agent looks the same wherever it is shown, and the next run is picked anew", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const first = show(<WorkingSprite run="tab" />);
  random.mockReturnValue(0.99);
  const second = show(<WorkingSprite run="tab" />), other = show(<WorkingSprite run="another" />);
  expect(second.img()!.getAttribute("src")).toBe(first.img()!.getAttribute("src"));
  expect(other.img()!.getAttribute("src")).not.toBe(first.img()!.getAttribute("src"));
  // Turned off: both change to the same one.
  random.mockReturnValueOnce(0.2).mockReturnValueOnce(0.9);
  set({ animationsOff: [BUILT_IN[0].id] });
  expect(second.img()!.getAttribute("src")).toBe(first.img()!.getAttribute("src"));
  act(() => { first.root.unmount(); });
  random.mockReturnValue(0.99);
  const kept = second.img()!.getAttribute("src");
  expect(show(<WorkingSprite run="tab" />).img()!.getAttribute("src")).toBe(kept);
  document.body.innerHTML = "";
  random.mockRestore();
});
test("a run that is over is forgotten", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const { root, img } = show(<WorkingSprite run="over" />);
  const was = img()!.getAttribute("src");
  act(() => root.unmount());
  random.mockReturnValue(0.99);
  expect(show(<WorkingSprite run="over" />).img()!.getAttribute("src")).not.toBe(was);
  random.mockRestore();
});
