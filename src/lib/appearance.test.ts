import { beforeEach, expect, test, vi } from "vitest";

const disk = vi.hoisted(() => ({ values: {} as Record<string, unknown> }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async (k: string) => disk.values[k], set: async (k: string, v: unknown) => { disk.values[k] = v; } }) }));
import { DEFAULTS, getAppearance, loadAppearance, readAppearance, setAppearance, subscribe } from "./appearance";

beforeEach(async () => { disk.values = {}; await loadAppearance(); });

test("what is stored wrong falls back to the default, the rest stays", () => {
  expect(readAppearance(undefined)).toEqual(DEFAULTS);
  expect(readAppearance({ themeId: 3, accent: "#ff0000", animationSpeed: "fast", customThemes: {}, projectLine: false, other: 1 })).toEqual({ ...DEFAULTS, accent: "#ff0000", projectLine: false });
});
test("the light or dark theme chosen before is kept", async () => {
  disk.values = { theme: "light" };
  await loadAppearance();
  expect(getAppearance().themeId).toBe("light");
});
test("a change is told and saved", async () => {
  const told = vi.fn();
  const stop = subscribe(told);
  setAppearance({ accent: "#123456" });
  stop();
  expect(told).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(disk.values.appearance).toMatchObject({ accent: "#123456", themeId: "dark" }));
  await loadAppearance();
  expect(getAppearance().accent).toBe("#123456");
});
