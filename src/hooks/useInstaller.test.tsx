// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { dropTab, setDraft } from "../lib/drafts";
import { useInstaller, type Installer } from "./useInstaller";

const relaunch = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { dropTab("t"); relaunch.mockClear(); });

function mount(update: object) {
  let out!: Installer;
  const Probe = () => { out = useInstaller(update as never); return null; };
  act(() => createRoot(document.createElement("div")).render(<Probe />));
  return { run: () => act(() => out.run()), get: () => out };
}
const write = () => setDraft("t", "C:\\p\\a.ts", { text: "x", base: "1", original: "" });

test("an update never restarts over unsaved text, also when it was typed during the download", async () => {
  const update = { download: vi.fn(async () => {}), install: vi.fn(async () => {}) };
  const app = mount(update);
  write();
  await app.run();
  expect(update.download).not.toHaveBeenCalled();
  expect(app.get()).toMatchObject({ state: "idle", error: "Save or discard your changes first: a.ts" });
  dropTab("t");
  update.download.mockImplementationOnce(async () => write());
  await app.run();
  expect(update.install).not.toHaveBeenCalled();
  expect(app.get().error).toBe("Save or discard your changes first: a.ts");
  dropTab("t");
  await app.run();
  expect(update.install).toHaveBeenCalledTimes(1);
  expect(relaunch).toHaveBeenCalledTimes(1);
});
