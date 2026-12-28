// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { ProjectSettings } from "./ProjectSettings";
import { getAppearance } from "../../lib/appearance";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("the project color on tabs can be turned off", () => {
  const host = document.body.appendChild(document.createElement("div"));
  act(() => createRoot(host).render(<ProjectSettings />));
  expect(host.querySelector(".settings-row-title")!.textContent).toBe("Project color on tabs");
  expect(host.querySelector(".settings-row-desc")!.textContent).toBe("A thin line on each tab, so tabs of one project are easy to spot.");
  const box = host.querySelector("input")!;
  expect(box.getAttribute("aria-label")).toBe("Project color on tabs");
  expect(box.checked).toBe(true);
  act(() => box.click());
  expect(getAppearance().projectLine).toBe(false);
  expect(box.checked).toBe(false);
});

test("the strength of project colors is a slider, soft at first, and holds everywhere at once", () => {
  const host = document.body.appendChild(document.createElement("div"));
  act(() => createRoot(host).render(<ProjectSettings />));
  const shown = () => document.documentElement.style.getPropertyValue("--project-strength");
  const slider = host.querySelector<HTMLInputElement>('input[aria-label="Strength of project colors"]')!;
  expect([slider.value, shown()]).toEqual(["40", "40%"]);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "75");
  act(() => { slider.dispatchEvent(new Event("input", { bubbles: true })); });
  expect([getAppearance().projectStrength, shown()]).toEqual([75, "75%"]);
});
