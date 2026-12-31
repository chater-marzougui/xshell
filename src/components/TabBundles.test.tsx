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
  const actions = { create: vi.fn(() => "new"), put: vi.fn(), rename: vi.fn(), recolor: vi.fn(), fold: vi.fn(), remove: vi.fn(), setTeam: vi.fn(), createTeam: vi.fn(), setLeader: vi.fn() };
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
test("a whole group is dragged by its label, and letting go does not fold it", () => {
  const { host, chip, actions, props } = bar({ onReorderTabs: vi.fn() });
  const c = host.querySelectorAll<HTMLElement>(".tab-item")[2];
  const fire = (type: string, x: number, on: EventTarget = window) => act(() => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 5, button: 0 })); });
  document.elementsFromPoint = () => []; document.elementFromPoint = () => c;
  c.getBoundingClientRect = () => ({ left: 100, top: 0, width: 100, height: 30 }) as DOMRect;
  fire("pointerdown", 10, chip);
  fire("pointermove", 180);
  expect(document.querySelector(".drag-ghost")!.textContent).toBe("acme");
  expect(c.querySelector(".tab-drop-line-after")).toBeTruthy();
  fire("pointerup", 180);
  expect(props.onReorderTabs.mock.calls[0][0].map((t: Tab) => t.id)).toEqual(["c", "a", "b"]);
  click(chip);
  expect(actions.fold).not.toHaveBeenCalled();
});
test("a Claude chat of a group becomes its orchestrator from the menu, and stops being it", () => {
  const list = [tab("a", { bundleId: "x", shellMode: "claude", agent: "claude" }), tab("b", { bundleId: "x", shellMode: "claude", agent: "codex" }), tab("c", { shellMode: "claude", agent: "claude" }), tab("d", { bundleId: "x", shellMode: "claude", leads: true })];
  const { host, actions } = bar({ tabs: list, entries: list.map(t => ({ kind: "tab", id: t.id, tab: t })) });
  const items = host.querySelectorAll(".tab-item");
  const find = (el: Element, name: string) => menu(el).find(i => i.textContent === name);
  expect(find(items[1], "Make orchestrator")).toBeUndefined();
  expect(find(items[2], "Make orchestrator")).toBeUndefined(); // in no group
  click(find(items[0], "Make orchestrator")!);
  expect(actions.setLeader).toHaveBeenCalledWith("x", "a");
  click(find(items[3], "Stop being orchestrator")!);
  expect(actions.setLeader).toHaveBeenLastCalledWith("x", undefined);
});
test("the menu of a chat puts it to sleep or keeps it awake, and one that sleeps shows it", () => {
  const chat = (id: string, more: Partial<Tab> = {}) => tab(id, { shellMode: "claude", sessionId: `s-${id}`, projectPath: "/p", ...more });
  const list = [chat("a"), chat("b", { asleep: true }), chat("c", { staysAwake: true })], onSleep = vi.fn(), onStayAwake = vi.fn();
  const { host } = bar({ tabs: list, entries: list.map(t => ({ kind: "tab", id: t.id, tab: t })), bundles: [], onSleep, onStayAwake, visibleTabIds: ["c"] });
  const [a, b, c] = host.querySelectorAll(".tab-item");
  const named = (el: Element, name: string) => menu(el).find(i => i.textContent === name);
  expect([a, b, c].map(e => !!e.querySelector("[aria-label=Asleep]"))).toEqual([false, true, false]);
  click(named(a, "Sleep now")!);
  expect(onSleep).toHaveBeenCalledWith("a");
  expect(named(b, "Sleep now")).toBeUndefined();
  expect(named(c, "Sleep now")).toBeUndefined();
  click(named(a, "Always keep awake")!);
  expect(onStayAwake).toHaveBeenLastCalledWith("a", true);
  click(named(c, "Let it sleep when idle")!);
  expect(onStayAwake).toHaveBeenLastCalledWith("c", false);
});
