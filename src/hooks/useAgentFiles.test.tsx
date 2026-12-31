// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../types";

const calls = vi.hoisted(() => ({ invoke: vi.fn(async () => undefined), heard: new Map<string, (e: { payload: unknown }) => void>() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, fn: never) => { calls.heard.set(name, fn); return () => calls.heard.delete(name); } }));
import { onShowFile } from "../lib/openFiles";
import { useAgentFiles } from "./useAgentFiles";

const tabs = [{ id: "a", type: "terminal", title: "a", projectPath: "/p" }] as Tab[];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mount = async (first: { ready: boolean; on: boolean }) => {
  const root = createRoot(document.createElement("div"));
  function Page(p: { ready: boolean; on: boolean }) { useAgentFiles({ ...p, tabs, active: null }); return null; }
  const show = (p: { ready: boolean; on: boolean }) => act(async () => root.render(<Page {...p} />));
  await show(first);
  return show;
};
beforeEach(() => { calls.invoke.mockClear(); calls.heard.clear(); });

test("a file an agent shows opens in its tab, and in the browser when there is no place for it", async () => {
  const shown: string[] = [];
  const stop = onShowFile("a", path => shown.push(path));
  await mount({ ready: true, on: true });
  calls.heard.get("show-file")!({ payload: { tab: "a", cwd: "/p", path: "/p/plan.md" } });
  expect(shown).toEqual(["/p/plan.md"]);
  calls.heard.get("show-file")!({ payload: { tab: null, cwd: "/other", path: "/other/x.html" } });
  expect(shown).toHaveLength(1);
  expect(calls.invoke).toHaveBeenCalledWith("open_in_browser", { path: "/other/x.html" });
  stop();
});

test("the skill follows the setting, once that is loaded", async () => {
  const show = await mount({ ready: false, on: true });
  expect(calls.invoke).not.toHaveBeenCalled();
  await show({ ready: true, on: false });
  expect(calls.invoke).toHaveBeenLastCalledWith("set_show_skill", { on: false });
});
