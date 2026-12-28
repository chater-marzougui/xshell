// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useUpdateCheck, type UpdateInfo } from "./useUpdateCheck";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const app = vi.hoisted(() => ({ version: "1.6.0" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => app.version }));
// What the plugin answers in our builds.
vi.mock("@tauri-apps/plugin-updater", () => ({ check: async () => { throw "Updater does not have any endpoints set."; } }));

const release = (tag_name: string, more = {}) => ({ tag_name, html_url: `https://github.com/x/${tag_name}`, body: `notes ${tag_name}`, published_at: "2026-12-28T20:21:21Z", ...more });
afterEach(() => { vi.unstubAllGlobals(); app.version = "1.6.0"; });

async function run(answer: () => Promise<unknown>) {
  const fetched = vi.fn(answer);
  vi.stubGlobal("fetch", fetched);
  let info!: UpdateInfo;
  const Probe = () => { info = useUpdateCheck(); return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => { root.render(<Probe />); });
  act(() => root.unmount());
  return { info, url: String((fetched.mock.calls as unknown[][])[0]?.[0]) };
}
const releases = (...list: unknown[]) => run(async () => ({ ok: true, json: async () => list }));

test("the newest release of this fork is the latest version, without an updater", async () => {
  const { info, url } = await releases(release("v1.6.0"), release("v1.5.0"));
  expect(url).toContain("/chater-marzougui/xshell/releases");
  expect(info).toMatchObject({ loading: false, error: null, currentVersion: "1.6.0", latestVersion: "1.6.0", updateAvailable: false, update: null });
});

test("a newer one is offered with its page and notes; numbers are compared, not text", async () => {
  app.version = "1.9.0";
  const { info } = await releases(release("v1.2.0"), release("v1.10.0"), release("v2.0.0", { draft: true }));
  expect(info).toMatchObject({ latestVersion: "1.10.0", updateAvailable: true, releaseUrl: "https://github.com/x/v1.10.0", releaseNotes: "notes v1.10.0" });
});

test("a build ahead of the releases is up to date", async () => {
  app.version = "1.7.0";
  expect((await releases(release("v1.6.0"))).info.updateAvailable).toBe(false);
});

test("only GitHub not answering is an error", async () => {
  expect((await run(async () => { throw new Error("offline"); })).info).toMatchObject({ error: "offline", latestVersion: null, loading: false });
  expect((await run(async () => ({ ok: false, status: 403 }))).info.error).toBe("GitHub answered 403");
  expect((await releases()).info).toMatchObject({ error: null, latestVersion: null });
});
