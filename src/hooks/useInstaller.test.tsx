// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dropTab, setDraft } from "../lib/drafts";
import { useInstaller, type Installer } from "./useInstaller";

const io = vi.hoisted(() => ({ calls: [] as [string, any][], during: async (_: any) => {} }));
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class { onmessage = (_: number) => {}; },
  invoke: async (cmd: string, args: any) => { io.calls.push([cmd, args]); if (cmd === "install_update") await io.during(args); },
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { io.calls = []; io.during = async () => {}; });
afterEach(() => { dropTab("t"); });

const program = { url: "https://x/xshell_1.8.0_x64.exe", sha256: "abc" };
function mount(what: typeof program | null = program) {
  let out!: Installer;
  const Probe = () => { out = useInstaller(what); return null; };
  act(() => createRoot(document.createElement("div")).render(<Probe />));
  return { run: () => act(() => out.run()), get: () => out };
}
const commands = () => io.calls.map(c => c[0]);
const write = () => setDraft("t", "C:\\p\\a.ts", { text: "x", base: "1", original: "" });

test("it downloads, shows how far it is, and restarts", async () => {
  const app = mount();
  let arrived = () => {}, done!: Promise<void>;
  io.during = args => { args.onProgress.onmessage(0.4); return new Promise(r => { arrived = r; }); };
  await act(async () => { done = app.get().run(); });
  expect(app.get()).toMatchObject({ state: "downloading", progress: 0.4 });
  await act(async () => { arrived(); await done; });
  expect(io.calls[0]).toEqual(["install_update", expect.objectContaining(program)]);
  expect(commands()).toEqual(["install_update", "restart_updated"]);
  expect(app.get().state).toBe("restarting");
});
test("an update never restarts over unsaved text; typed during the download, it can restart later", async () => {
  const app = mount();
  write();
  await app.run();
  expect(commands()).toEqual([]);
  expect(app.get()).toMatchObject({ state: "idle", error: "Save or discard your changes first: a.ts" });
  dropTab("t");
  io.during = async () => write();
  await app.run();
  expect(commands()).toEqual(["install_update"]);
  expect(app.get()).toMatchObject({ state: "installed", error: "Save or discard your changes first: a.ts" });
  dropTab("t");
  await app.run();
  expect(commands()).toEqual(["install_update", "restart_updated"]); // not downloaded again
});
test("a failed download is told, and can be tried again", async () => {
  const app = mount();
  io.during = async () => { throw "The download failed: offline"; };
  await app.run();
  expect(app.get()).toMatchObject({ state: "idle", error: "The download failed: offline" });
  io.during = async () => {};
  await app.run();
  expect(app.get().error).toBeNull();
  expect(commands().slice(-1)).toEqual(["restart_updated"]);
});
