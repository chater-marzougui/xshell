// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { useTaskbarBadge } from "./useTaskbarBadge";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const calls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({
  setOverlayIcon: async (icon?: { text: string }) => { calls.push(["overlay", icon?.text]); },
  setBadgeCount: async (count?: number) => { calls.push(["badge", count]); },
}) }));
vi.mock("@tauri-apps/api/image", () => ({ Image: { new: async (rgba: unknown, width: number, height: number) => {
  // The pixels only survive the trip to Rust as a Uint8Array.
  if (!(rgba instanceof Uint8Array) || width !== 32 || height !== 32) throw new Error("bad image");
  const text = drawn;
  await new Promise(done => setTimeout(done, 5));
  return { text, close: async () => { calls.push(["close", text]); } };
} } }));

let drawn = "";
const context = { beginPath() {}, arc() {}, fill() {}, fillText(text: string) { drawn = text; }, getImageData: () => ({ data: new Uint8ClampedArray(32 * 32 * 4) }) };

beforeEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as any);
});

function mount(userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)") {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  const Probe = ({ count, on }: { count: number; on: boolean }) => { useTaskbarBadge(count, on); return null; };
  const root = createRoot(document.createElement("div"));
  return async (count: number, on = true) => {
    await act(async () => root.render(<Probe count={count} on={on} />));
    await act(async () => { await new Promise(done => setTimeout(done, 20)); });
  };
}
const overlays = () => calls.filter(c => c[0] === "overlay").map(c => c[1]);

test("on Windows the number goes on the icon, only when it changes, and goes at 0 or switched off", async () => {
  const set = mount();
  await set(0);
  await set(3);
  await set(3);
  await set(12);
  await set(15);
  await set(0);
  await set(2);
  await set(2, false);
  expect(overlays()).toEqual([undefined, "3", "9+", undefined, "2", undefined]);
  expect(calls.filter(c => c[0] === "close").map(c => c[1])).toEqual(["3", "9+", "2"]);
});

test("a slow picture does not come back after the number is gone", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0)");
  const Probe = ({ count }: { count: number }) => { useTaskbarBadge(count, true); return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe count={4} />));
  await act(async () => root.render(<Probe count={0} />));
  await act(async () => { await new Promise(done => setTimeout(done, 30)); });
  expect(overlays()[overlays().length - 1]).toBeUndefined();
  expect(overlays()).toContain("4");
});

test("elsewhere the badge count is used", async () => {
  const set = mount("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
  await set(3);
  await set(0);
  expect(calls).toEqual([["badge", 3], ["badge", undefined]]);
});
