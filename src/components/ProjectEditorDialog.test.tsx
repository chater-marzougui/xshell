// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ProjectEditorDialog } from "./ProjectEditorDialog";
import type { ProjectSettings } from "../types";

const invoke = vi.hoisted(() => vi.fn());
const pick = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: pick }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLElement;
beforeEach(() => {
  invoke.mockReset().mockImplementation(async (cmd: string) => cmd === "read_file_bytes" ? new ArrayBuffer(4) : "data:image/png;base64,");
  pick.mockReset().mockResolvedValue("C:\\pics\\sea.jpg");
  URL.createObjectURL = vi.fn(() => "blob:1");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

async function dialog(settings: ProjectSettings = {}) {
  const onSave = vi.fn();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const project = { name: "shop", path: "C:\\shop", encoded_name: "", session_count: 0, last_active: "" };
  await act(async () => root.render(<ProjectEditorDialog project={project} settings={settings} onSave={onSave} onClose={vi.fn()} />));
  return onSave;
}
const button = (name: string) => [...host.querySelectorAll("button")].find(b => b.textContent!.trim() === name);
const press = async (name: string) => { await act(async () => button(name)!.click()); };
const slider = () => host.querySelector<HTMLInputElement>('input[aria-label="Strength"]');

test("an image icon keeps its color, and can be given one", async () => {
  const onSave = await dialog({ icon: "img:C:\\i.png", color: "#112233" });
  expect([...host.querySelectorAll("label")].map(l => l.textContent)).toContain("Color");
  await press("Save");
  expect(onSave.mock.calls[0][0]).toMatchObject({ icon: "img:C:\\i.png", color: "#112233" });
});

test("a chosen picture is previewed and saved at strength 20", async () => {
  const onSave = await dialog();
  expect(slider()).toBeNull();
  expect(button("Remove")).toBeUndefined();
  await press("Choose picture...");
  expect(pick.mock.calls[0][0].filters[0].extensions).toEqual(["png", "jpg", "jpeg", "webp", "gif", "svg"]);
  expect(host.querySelector(".project-background-preview img")!.getAttribute("src")).toBe("blob:1");
  expect(slider()!.value).toBe("20");
  expect(slider()!.min).toBe("5");
  expect(slider()!.max).toBe("60");
  expect(slider()!.getAttribute("aria-label")).toBe("Strength");
  await press("Save");
  expect(onSave.mock.calls[0][0].background).toEqual({ path: "C:\\pics\\sea.jpg", strength: 20 });
});

test("the saved strength is shown and can be changed", async () => {
  const onSave = await dialog({ background: { path: "C:\\a.png", strength: 40 } });
  expect(slider()!.value).toBe("40");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider(), "55");
    slider()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelector<HTMLElement>(".project-background-preview .project-background")!.style.opacity).toBe("0.55");
  await press("Save");
  expect(onSave.mock.calls[0][0].background).toEqual({ path: "C:\\a.png", strength: 55 });
});

test("Remove saves no background", async () => {
  const onSave = await dialog({ background: { path: "C:\\a.png", strength: 40 } });
  await press("Remove");
  expect(slider()).toBeNull();
  await press("Save");
  expect(onSave.mock.calls[0][0].background).toBeUndefined();
});

test("a picture that can't be read is said so", async () => {
  invoke.mockRejectedValue("The system cannot find the file specified. (os error 2)");
  await dialog({ background: { path: "C:\\gone.png", strength: 20 } });
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("This picture can't be read.");
});

test("a picture that is too large says that too", async () => {
  invoke.mockRejectedValue("This file is too large");
  await dialog({ background: { path: "C:\\huge.png", strength: 20 } });
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("This picture can't be read. This file is too large.");
});

test("a picture that does not decode is said so", async () => {
  await dialog({ background: { path: "C:\\bad.png", strength: 20 } });
  act(() => { host.querySelector(".project-background-preview img")!.dispatchEvent(new Event("error")); });
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("This picture can't be read.");
});

test("the color has an opacity of its own, which follows the general setting until it is changed", async () => {
  const opacity = () => host.querySelector<HTMLInputElement>('input[aria-label="Color opacity"]')!;
  let onSave = await dialog();
  expect(opacity().value).toBe("40");
  await press("Save");
  expect(onSave.mock.calls[0][0].colorStrength).toBeUndefined();
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(opacity(), "15"); opacity().dispatchEvent(new Event("input", { bubbles: true })); });
  await press("Save");
  expect(onSave.mock.calls[1][0].colorStrength).toBe(15);
  act(() => root.unmount());
  onSave = await dialog({ color: "#112233", colorStrength: 70 });
  expect(opacity().value).toBe("70");
  await press("Default");
  expect(opacity().value).toBe("40");
  await press("Save");
  expect(onSave.mock.calls[0][0]).toMatchObject({ color: "#112233", colorStrength: undefined });
});
