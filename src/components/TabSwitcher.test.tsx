// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setRecording, setShortcuts } from "../lib/shortcuts";
import type { Tab } from "../types";
import type { TabBarEntry } from "./TabBar";
import { TabSwitcher } from "./TabSwitcher";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tab = (id: string, lastActiveAt: number): Tab => ({ id, type: "terminal", title: `Chat ${id}`, projectPath: "", projectName: `proj-${id}`, lastActiveAt });
const TABS = [tab("a", 3), tab("b", 2), tab("c", 1)];
const entriesOf = (tabs: Tab[]): TabBarEntry[] => tabs.map(t => ({ kind: "tab", id: t.id, tab: t }));

const cleanups: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); document.body.innerHTML = ""; setShortcuts({}); setRecording(false); vi.useRealTimers(); });

function open(activeTabId = "a", tabs = TABS) {
  const selected = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = (list: Tab[], active = activeTabId) => act(() => root.render(<TabSwitcher entries={entriesOf(list)} tabs={list} activeTabId={active} tabStatus={{ b: "waiting" }} projectIcons={{}} onSelect={selected} />));
  render(tabs);
  cleanups.push(() => act(() => root.unmount()));
  const send = (type: string, key: string, mods: KeyboardEventInit) => {
    const ev = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...mods });
    act(() => { window.dispatchEvent(ev); });
    return ev;
  };
  const down = (key: string, mods: KeyboardEventInit = {}) => send("keydown", key, mods);
  const up = (key: string, mods: KeyboardEventInit = {}) => send("keyup", key, mods);
  const next = () => down("Tab", { ctrlKey: true });
  const back = () => down("Tab", { ctrlKey: true, shiftKey: true });
  const release = () => up("Control");
  const wait = () => act(() => { vi.advanceTimersByTime(120); });
  const rows = () => [...host.querySelectorAll<HTMLElement>("[role=option]")];
  const titles = () => rows().map(r => r.querySelector(".ts-row-title")!.textContent);
  const current = () => host.querySelector("[aria-selected=true] .ts-row-title")?.textContent ?? null;
  const list = () => host.querySelector("[role=listbox]");
  return { host, render, selected, down, up, next, back, release, wait, rows, titles, current, list };
}

test("the list shows after 120 ms, in the order of the tab bar, with the next tab selected", () => {
  const { next, wait, list, titles, current, rows } = open("b");
  next();
  act(() => { vi.advanceTimersByTime(119); });
  expect(list()).toBeNull();
  act(() => { vi.advanceTimersByTime(1); });
  expect(list()!.getAttribute("aria-label")).toBe("Open tabs");
  expect(titles()).toEqual(["Chat a", "Chat b", "Chat c"]);
  expect(current()).toBe("Chat c");
  expect(rows()[1].querySelector(".ts-row-sub")!.textContent).toBe("proj-b");
  expect(rows()[1].querySelector("[role=status]")!.getAttribute("aria-label")).toBe("Needs your attention");
});

test("a quick press goes to the next tab without a list", () => {
  const { next, release, wait, list, selected } = open();
  next();
  release();
  wait();
  expect(list()).toBeNull();
  expect(selected.mock.calls).toEqual([["b"]]);
});

test("from the last tab it goes on with the first, and back from the first to the last", () => {
  const { render, next, back, release, selected } = open("c");
  next();
  release();
  render(TABS, "a");
  back();
  release();
  expect(selected.mock.calls).toEqual([["a"], ["c"]]);
});

test("the time a tab was used changes nothing", () => {
  const { next, wait, titles, current } = open("a", [tab("a", 1), tab("b", 2), tab("c", 9)]);
  next();
  wait();
  expect(titles()).toEqual(["Chat a", "Chat b", "Chat c"]);
  expect(current()).toBe("Chat b");
});

test("from Home the first press selects the first tab", () => {
  const { next, wait, current } = open("home");
  next();
  wait();
  expect(current()).toBe("Chat a");
});

test("Tab moves down, Shift+Tab up, both wrap", () => {
  const { next, back, wait, current, release, selected } = open();
  next();
  wait();
  expect(current()).toBe("Chat b");
  next();
  expect(current()).toBe("Chat c");
  next();
  expect(current()).toBe("Chat a");
  back();
  expect(current()).toBe("Chat c");
  release();
  expect(selected.mock.calls).toEqual([["c"]]);
});

test("Escape, the window losing focus and a click beside the list change nothing", () => {
  const { host, next, down, release, wait, list, selected } = open();
  for (const close of [
    () => down("Escape", { ctrlKey: true }),
    () => act(() => { window.dispatchEvent(new Event("blur")); }),
    () => act(() => { host.querySelector<HTMLElement>(".tsw-overlay")!.click(); }),
  ]) {
    next();
    wait();
    expect(list()).not.toBeNull();
    close();
    expect(list()).toBeNull();
    release();
  }
  expect(selected).not.toHaveBeenCalled();
});

test("a click on a row opens it", () => {
  const { next, wait, rows, release, list, selected } = open();
  next();
  wait();
  act(() => { rows()[2].click(); });
  expect(list()).toBeNull();
  release();
  expect(selected.mock.calls).toEqual([["c"]]);
});

test("with no tab to go to nothing opens, and the keys are still taken", () => {
  const { next, release, wait, list, selected } = open("a", [TABS[0]]);
  const ev = next();
  wait();
  release();
  expect(ev.defaultPrevented).toBe(true);
  expect(list()).toBeNull();
  expect(selected).not.toHaveBeenCalled();
});

test("keys don't reach the terminal, and other keys do once it is closed", () => {
  const { next, down, release } = open();
  const terminal = vi.fn();
  const input = document.body.appendChild(document.createElement("textarea"));
  input.addEventListener("keydown", terminal);
  const press = (key: string) => {
    const ev = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(ev); });
    return ev;
  };
  expect(press("Tab").defaultPrevented).toBe(true);
  expect(press("c").defaultPrevented).toBe(true);
  expect(terminal).not.toHaveBeenCalled();
  release();
  expect(press("c").defaultPrevented).toBe(false);
  expect(terminal).toHaveBeenCalledTimes(1);
  expect(next().defaultPrevented).toBe(true);
  expect(down("Escape").defaultPrevented).toBe(true);
  expect(down("Escape").defaultPrevented).toBe(false);
});

test("nothing happens while a shortcut is being recorded", () => {
  const { next, release, wait, list, selected } = open();
  setRecording(true);
  const ev = next();
  wait();
  release();
  expect(ev.defaultPrevented).toBe(false);
  expect(list()).toBeNull();
  expect(selected).not.toHaveBeenCalled();
});

test("the order stays fixed while the list is open, and a closed tab leaves it", () => {
  const { render, next, wait, titles, current, release, selected } = open();
  next();
  wait();
  render([tab("a", 3), tab("b", 2), tab("c", 9)]);
  expect(titles()).toEqual(["Chat a", "Chat b", "Chat c"]);
  render([tab("a", 3), tab("c", 9)]);
  expect(titles()).toEqual(["Chat a", "Chat c"]);
  expect(current()).toBe("Chat c");
  release();
  expect(selected.mock.calls).toEqual([["c"]]);
});

test("chosen keys: the other modifiers open the tab, Shift does not", () => {
  setShortcuts({ recentTab: "Alt+J" });
  const { down, up, next, wait, current, list, selected } = open();
  expect(next().defaultPrevented).toBe(false);
  down("j", { altKey: true });
  wait();
  down("j", { altKey: true });
  expect(current()).toBe("Chat c");
  down("J", { altKey: true, shiftKey: true });
  expect(current()).toBe("Chat b");
  up("Shift", { altKey: true });
  expect(list()).not.toBeNull();
  up("Alt");
  expect(selected.mock.calls).toEqual([["b"]]);
});

test("an F key switches at once", () => {
  setShortcuts({ recentTab: "F4" });
  const { down, wait, list, selected } = open();
  down("F4");
  down("F4", { repeat: true });
  wait();
  expect(list()).toBeNull();
  expect(selected.mock.calls).toEqual([["b"]]);
});

test("switched off, Ctrl+Tab is left alone", () => {
  setShortcuts({ recentTab: null });
  const { next, wait, list } = open();
  expect(next().defaultPrevented).toBe(false);
  wait();
  expect(list()).toBeNull();
});

test("Ctrl+Shift+Tab opens from the end, and the terminal doesn't get it", () => {
  const { back, wait, current, release, selected } = open();
  const terminal = vi.fn();
  const input = document.body.appendChild(document.createElement("textarea"));
  input.addEventListener("keydown", terminal);
  const ev = new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
  act(() => { input.dispatchEvent(ev); });
  wait();
  expect(ev.defaultPrevented).toBe(true);
  expect(terminal).not.toHaveBeenCalled();
  expect(current()).toBe("Chat c");
  back();
  expect(current()).toBe("Chat b");
  release();
  expect(selected.mock.calls).toEqual([["b"]]);
});

test("with no tab to go to, the Shift chord is still taken", () => {
  const { back, wait, list } = open("a", [TABS[0]]);
  expect(back().defaultPrevented).toBe(true);
  wait();
  expect(list()).toBeNull();
});

test("keys chosen with Shift are not opened without it", () => {
  setShortcuts({ recentTab: "Ctrl+Shift+J" });
  const { down, wait, list } = open();
  expect(down("j", { ctrlKey: true }).defaultPrevented).toBe(false);
  wait();
  expect(list()).toBeNull();
});

test("a Shift variant that another shortcut uses is left to it", () => {
  setShortcuts({ recentTab: "Ctrl+P", findFilesOutside: null });
  const { down, wait, list } = open();
  expect(down("P", { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
  wait();
  expect(list()).toBeNull();
});

test("a group row shows its name, panes and what one of them needs", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  cleanups.push(() => act(() => root.unmount()));
  const group = { id: "g", name: "Servers", layout: { kind: "split", direction: "col", ratio: 0.5, children: [{ kind: "leaf", tabId: "b" }, { kind: "leaf", tabId: "c" }] } } as const;
  const entries: TabBarEntry[] = [{ kind: "tab", id: "a", tab: TABS[0] }, { kind: "group", id: "g", group: group as any }];
  act(() => root.render(<TabSwitcher entries={entries} tabs={TABS} activeTabId="a" tabStatus={{ c: "waiting" }} projectIcons={{}} onSelect={() => {}} />));
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true })); });
  act(() => { vi.advanceTimersByTime(120); });
  const row = host.querySelector<HTMLElement>("[aria-selected=true]")!;
  expect(row.querySelector(".ts-row-title")!.textContent).toBe("Servers");
  expect(row.querySelector(".ts-row-sub")!.textContent).toBe("2 panes");
  expect(row.querySelector(".tsw-icon svg")).not.toBeNull();
  expect(row.querySelector("[role=status]")!.getAttribute("aria-label")).toBe("Needs your attention");
});

test("the selected tab is announced to screen readers", () => {
  const { host, next, wait, release } = open();
  const live = host.querySelector("[aria-live=polite]")!; // there before it has anything to say
  expect(live.textContent).toBe("");
  next();
  wait();
  expect(live.textContent).toBe("Chat b, proj-b");
  next();
  expect(live.textContent).toBe("Chat c, proj-c");
  release();
  expect(live.textContent).toBe("");
});
