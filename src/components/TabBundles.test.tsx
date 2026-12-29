// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { TabBar } from "./TabBar";
import type { Tab } from "../types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve([])) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, shellMode: "raw", ...over });
const tabs = [tab("a", { bundleId: "x" }), tab("b", { bundleId: "x" }), tab("c")];
function bar(more: any = {}, bundle: any = {}) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const actions = { create: vi.fn(() => "new"), put: vi.fn(), rename: vi.fn(), recolor: vi.fn(), fold: vi.fn(), remove: vi.fn(), setTeam: vi.fn(), createTeam: vi.fn() };
  const props: any = {
    tabs, entries: tabs.map(t => ({ kind: "tab", id: t.id, tab: t })), bundles: [{ id: "x", name: "acme", color: "#123456", ...bundle }], bundleActions: actions,
    tabStatus: {}, closingTabIds: new Set(), activeTabId: "c", projectIcons: {}, pinnedProjects: [], openSessionIds: new Set(), installedAgents: {}, defaultShell: "pwsh", onSelectTab: vi.fn(), ...more,
  };
  act(() => root.render(<TabBar {...props} />));
  const texts = (sel: string) => [...host.querySelectorAll(sel)].map(e => e.textContent);
  return { host, actions, props, texts, chip: host.querySelector<HTMLElement>(".tab-bundle")! };
}
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const menu = (el: Element) => { act(() => { el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); }); return [...document.querySelectorAll(".ctx-item")]; };

test("a bundle has one label before its tabs, which folds it", () => {
  const { host, chip, actions, texts } = bar();
  expect(host.querySelectorAll(".tab-bundle")).toHaveLength(1);
  expect(chip.textContent).toBe("acme");
  expect(chip.getAttribute("aria-expanded")).toBe("true");
  expect(texts(".tab-item-title")).toEqual(["a", "b", "c"]);
  expect(host.querySelectorAll(".tab-bundle-line")).toHaveLength(2);
  click(chip);
  expect(actions.fold).toHaveBeenCalledWith("x");
});
test("folded, it shows how many tabs there are and the most urgent status", () => {
  const { chip, texts, host } = bar({ tabStatus: { a: "working", b: "waiting" }, activeTabId: "b" }, { folded: true });
  expect(texts(".tab-item-title")).toEqual(["c"]);
  expect(chip.textContent).toBe("acme2");
  expect(chip.querySelector(".tab-status-waiting")).not.toBeNull();
  expect(chip.classList.contains("active")).toBe(true);
  expect(host.querySelector(".tab-item[data-idx='2']")).not.toBeNull(); // keeps its place for dragging
});
test("Alt+digit counts only the tabs that show", () => {
  const { props } = bar({}, { folded: true });
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1", key: "&", altKey: true })); });
  expect(props.onSelectTab).toHaveBeenCalledWith("c");
});
test("the menu of a tab makes a bundle, adds to one and takes out", () => {
  const { host, actions } = bar();
  const [a, , c] = host.querySelectorAll(".tab-item");
  const named = (items: Element[], name: string) => items.find(i => i.textContent === name)!;
  expect(named(menu(c), "Remove from group")).toBeUndefined();
  click(named(menu(c), "Add to acme"));
  expect(actions.put).toHaveBeenLastCalledWith("c", "x");
  expect(named(menu(a), "Add to acme")).toBeUndefined();
  click(named(menu(a), "Remove from group"));
  expect(actions.put).toHaveBeenLastCalledWith("a", undefined);
  click(named(menu(c), "New tab group"));
  expect(actions.create).toHaveBeenCalledWith("c");
});
test("the label can be renamed, recolored and dissolved", () => {
  const { host, chip, actions } = bar();
  const items = menu(chip);
  expect(items.map(i => i.textContent)).toEqual(["Rename", "Change color", "Fold", "Make it a team", "Ungroup"]);
  click(items[1]); expect(actions.recolor).toHaveBeenCalledWith("x");
  click(menu(chip)[3]); expect(actions.setTeam).toHaveBeenCalledWith("x", {});
  click(menu(chip)[4]); expect(actions.remove).toHaveBeenCalledWith("x");
  click(menu(chip)[0]);
  const input = host.querySelector<HTMLInputElement>(".tab-bundle-rename input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "team"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(actions.rename).toHaveBeenCalledWith("x", "team");
});
test("a team is marked, and its panel can be hidden and shown", () => {
  const { chip, actions } = bar({}, { team: { hidden: true } });
  expect(chip.querySelector("[aria-label=Team]")).not.toBeNull();
  const item = menu(chip).find(i => i.textContent === "Show team panel")!;
  click(item);
  expect(actions.setTeam).toHaveBeenCalledWith("x", { hidden: false });
});
