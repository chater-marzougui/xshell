// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class {} }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ set: async () => {}, get: async () => undefined }) }));
import { getAppearance } from "../../lib/appearance";
import { AgentLookSettings } from "./AgentLookSettings";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("off at first; it goes on only when the skill could be written, and always off", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  act(() => createRoot(host).render(<AgentLookSettings />));
  const click = () => act(async () => { host.querySelector("input")!.click(); });
  expect(getAppearance().agentsCanChange).toBe(false);
  invoke.mockRejectedValueOnce("no access");
  await click();
  expect(getAppearance().agentsCanChange).toBe(false);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("no access");
  invoke.mockResolvedValue("C:\\t\\README.md");
  await click();
  expect(getAppearance().agentsCanChange).toBe(true);
  await click();
  expect(invoke).toHaveBeenLastCalledWith("set_look_skill", { on: false });
  expect(getAppearance().agentsCanChange).toBe(false);
});
