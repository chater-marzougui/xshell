// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RunMenu } from "./RunMenu";
import type { ProjectCommand } from "../types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const SCRIPTS = [{ name: "dev", command: "npm run dev" }, { name: "test", command: "npm run test" }];
const cleanups: (() => void)[] = [];
beforeEach(() => { invoke.mockReset().mockResolvedValue(SCRIPTS); });
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); document.body.innerHTML = ""; });

async function render(saved: ProjectCommand[] = []) {
  const onRun = vi.fn(), onSave = vi.fn();
  function Menu() {
    const [commands, setCommands] = useState(saved);
    return <RunMenu project={{ name: "shop", path: "C:\\My Work\\shop" }} commands={commands} onRun={onRun} onSave={c => { onSave(c); setCommands(c); }} showTooltip={() => {}} hideTooltip={() => {}} />;
  }
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<Menu />));
  cleanups.push(() => act(() => root.unmount()));
  const menu = () => host.querySelector<HTMLElement>('[role="dialog"]');
  const button = (name: string) => [...host.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
  const click = (name: string) => act(async () => button(name).click());
  const input = (label: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = (label: string, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(label), value);
    input(label).dispatchEvent(new Event("input", { bubbles: true }));
  });
  const open = () => click("Run a command in shop");
  return { host, menu, button, click, input, type, open, onRun, onSave };
}

const DEV: ProjectCommand = { id: "1", name: "Serve", command: "npm run dev" };

test("nothing is read or run until the button is pressed", async () => {
  const ui = await render([DEV]);
  expect(ui.menu()).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
  await ui.open();
  expect(invoke).toHaveBeenCalledWith("list_project_scripts", { projectPath: "C:\\My Work\\shop" });
  expect(ui.onRun).not.toHaveBeenCalled();
});

test("saved commands and the unsaved scripts, each one runs with a click", async () => {
  const ui = await render([DEV]);
  await ui.open();
  expect(ui.menu()!.textContent).toContain("From package.json");
  expect(ui.button("Servenpm run dev")).toBeDefined();
  expect(ui.button("devnpm run dev")).toBeUndefined();
  await ui.click("Servenpm run dev");
  expect(ui.onRun).toHaveBeenLastCalledWith("Serve", "npm run dev");
  expect(ui.menu()).toBeNull();
  await ui.open();
  await ui.click("testnpm run test");
  expect(ui.onRun).toHaveBeenLastCalledWith("test", "npm run test");
});

test("the pin saves a script", async () => {
  const ui = await render();
  await ui.open();
  await ui.click("Save test");
  expect(ui.onSave).toHaveBeenLastCalledWith([{ id: expect.any(String), name: "test", command: "npm run test" }]);
  expect(ui.button("testnpm run test")).toBeDefined();
  expect(ui.button("Save test")).toBeUndefined();
  expect(ui.onRun).not.toHaveBeenCalled();
});

test("adding a command, which may not be empty", async () => {
  const ui = await render([DEV]);
  await ui.open();
  await ui.click("Add a command…");
  expect(ui.button("Save").disabled).toBe(true);
  await ui.type("Name", "Docs");
  await ui.type("Command", "   ");
  expect(ui.button("Save").disabled).toBe(true);
  await ui.type("Command", 'py -m http.server --directory "my docs"');
  await ui.click("Save");
  expect(ui.onSave).toHaveBeenLastCalledWith([DEV, { id: expect.any(String), name: "Docs", command: 'py -m http.server --directory "my docs"' }]);
  expect(ui.input("Command")).toBeNull();
});

test("editing keeps the place and the id, removing takes it out", async () => {
  const other = { id: "2", name: "Lint", command: "npm run lint" };
  const ui = await render([DEV, other]);
  await ui.open();
  await ui.click("Edit Serve");
  expect(ui.input("Name").value).toBe("Serve");
  await ui.type("Name", "");
  await ui.type("Command", "npm start");
  await ui.click("Save");
  expect(ui.onSave).toHaveBeenLastCalledWith([{ id: "1", name: "npm start", command: "npm start" }, other]);
  await ui.click("Remove Lint");
  expect(ui.onSave).toHaveBeenLastCalledWith([{ id: "1", name: "npm start", command: "npm start" }]);
});

test("Escape closes the menu and forgets the form, so does a click elsewhere", async () => {
  const ui = await render();
  await ui.open();
  await ui.click("Add a command…");
  act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(ui.menu()).toBeNull();
  await ui.open();
  expect(ui.input("Command")).toBeNull();
  act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
  expect(ui.menu()).toBeNull();
});
