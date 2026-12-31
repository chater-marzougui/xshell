// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve([])) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
import { TeamStrip } from "./TeamStrip";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("the strip brings the panel back, and shows that an agent needs the user", () => {
  const host = document.createElement("div"), show = vi.fn(), root = createRoot(host);
  const team = { id: "x", name: "acme", color: "#123456", team: { hidden: true } };
  act(() => root.render(<TeamStrip team={team} statuses={["working", undefined]} onShow={show} />));
  expect(host.querySelector(".tab-status")).toBeNull();
  act(() => root.render(<TeamStrip team={team} statuses={["working", "waiting"]} onShow={show} />));
  expect(host.querySelector(".tab-status-waiting")).not.toBeNull();
  act(() => host.querySelector<HTMLElement>("[aria-label='Show the team panel']")!.click());
  expect(show).toHaveBeenCalled();
});
