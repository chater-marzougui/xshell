// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ProjectBackground } from "./ProjectBackground";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const observers: ((visible: boolean) => void)[] = [];
let visible = true;
const revoke = vi.fn();
let made = 0;

beforeEach(() => {
  vi.useFakeTimers();
  visible = true; made = 0;
  observers.length = 0;
  revoke.mockReset();
  invoke.mockReset().mockResolvedValue(new ArrayBuffer(4));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private seen: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { const say = (v: boolean) => this.seen([{ isIntersecting: v }]); observers.push(say); say(visible); }
    disconnect() {}
  });
  URL.createObjectURL = vi.fn(() => `blob:${++made}`);
  URL.revokeObjectURL = revoke;
});
const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers(); vi.unstubAllGlobals();
});

const picture = { path: "C:\\p.gif", strength: 30 };
async function show(background: typeof picture | undefined = picture) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<ProjectBackground background={background} />));
  return { host, root, img: () => host.querySelector("img"), layer: () => host.querySelector<HTMLElement>(".project-background") };
}
const close = (root: Root) => { roots.splice(roots.indexOf(root), 1); act(() => root.unmount()); };

test("nothing without a picture", async () => {
  const { host } = await show(null as any);
  expect(host.innerHTML).toBe("");
  expect(invoke).not.toHaveBeenCalled();
});

test("the picture is a layer as strong as chosen, hidden from screen readers", async () => {
  const { img, layer } = await show();
  expect(invoke).toHaveBeenCalledWith("read_file_bytes", { path: picture.path });
  expect(img()!.getAttribute("src")).toBe("blob:1");
  expect(img()!.getAttribute("alt")).toBe("");
  expect(layer()!.style.opacity).toBe("0.3");
  expect(layer()!.getAttribute("aria-hidden")).toBe("true");
  expect((URL.createObjectURL as any).mock.calls[0][0].type).toBe("image/gif");
});

test("a strength out of range is brought into it", async () => {
  expect((await show({ ...picture, strength: 100 })).layer()!.style.opacity).toBe("0.6");
  expect((await show({ ...picture, strength: 0 })).layer()!.style.opacity).toBe("0.05");
  expect((await show({ ...picture, strength: "x" as any })).layer()!.style.opacity).toBe("0.2");
});

test("tabs share one read, and the last one to let go frees it", async () => {
  const first = await show(), second = await show();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(second.img()!.getAttribute("src")).toBe("blob:1");
  close(first.root);
  expect(revoke).not.toHaveBeenCalled();
  close(second.root);
  expect(revoke).toHaveBeenCalledWith("blob:1");
  await show();
  expect(invoke).toHaveBeenCalledTimes(2);
});

test("a hidden tab reads nothing, and lets go a while after hiding", async () => {
  visible = false;
  const { img } = await show();
  expect(invoke).not.toHaveBeenCalled();
  await act(async () => observers[0](true));
  expect(img()).not.toBeNull();
  act(() => observers[0](false));
  expect(revoke).not.toHaveBeenCalled();
  act(() => vi.runAllTimers());
  expect(img()).toBeNull();
  expect(revoke).toHaveBeenCalledWith("blob:1");
});

test("a picture read after the tab is gone is freed at once", async () => {
  let done!: (data: ArrayBuffer) => void;
  invoke.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
  const { root } = await show();
  close(root);
  await act(async () => done(new ArrayBuffer(1)));
  expect(made).toBe(0);
});

test("a missing or broken picture shows no layer picture", async () => {
  invoke.mockRejectedValueOnce("No such file");
  expect((await show()).img()).toBeNull();
  const other = await show({ ...picture, path: "C:\\broken.png" });
  act(() => { other.img()!.dispatchEvent(new Event("error")); });
  expect(other.img()).toBeNull();
});

test("only pictures are read", async () => {
  expect((await show({ ...picture, path: "C:\\secrets.txt" })).img()).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});

test("the picture is mixed for the color it lies on, not for the theme", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  const blend = async (on: string) => { await act(async () => root.render(<ProjectBackground background={picture} on={on} />)); return host.querySelector<HTMLElement>(".project-background")!.style.mixBlendMode; };
  expect(await blend("#fdf6e3")).toBe("darken");
  expect(await blend("#011627")).toBe("lighten");
});
