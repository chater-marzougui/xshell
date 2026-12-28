// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { TabBar } from "./TabBar";
import { setAppearance } from "../lib/appearance";
import { projectColor } from "../lib/projectColor";
import type { Tab } from "../types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve([])) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; setAppearance({ projectLine: true }); });

const tab = (id: string, projectPath?: string): Tab => ({ id, type: "terminal", title: id, shellMode: "raw", projectPath });
const tabs = [tab("one", "C:\\shop"), tab("home"), tab("a", "C:\\a"), tab("b", "C:\\b"), tab("a2", "c:\\A")];
const split = (first: any, ...rest: any[]): any => rest.length ? { kind: "split", direction: "row", ratio: 0.5, children: [first, split(rest[0], ...rest.slice(1))] } : first;
const leaf = (tabId: string) => ({ kind: "leaf", tabId });
const group = { id: "g", name: "Group", layout: split(leaf("a"), leaf("b"), leaf("a2")) };

function bar() {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const props: any = {
    tabs, entries: [{ kind: "tab", id: "one", tab: tabs[0] }, { kind: "tab", id: "home", tab: tabs[1] }, { kind: "group", id: "g", group }],
    tabStatus: {}, closingTabIds: new Set(), activeTabId: "one", projectIcons: { "c:\\b": { color: "#123456" } }, pinnedProjects: [], openSessionIds: new Set(), installedAgents: {}, defaultShell: "pwsh",
  };
  act(() => root.render(<TabBar {...props} />));
  return [...host.querySelectorAll<HTMLElement>(".tab-item")];
}
const colors = (item: HTMLElement) => [...item.querySelectorAll<HTMLElement>(".tab-project-line > span")].map(s => s.style.getPropertyValue("--project-color"));

test("a tab has a line in its project's color, a group one per project", () => {
  const [one, home, grouped] = bar();
  expect(colors(one)).toEqual([projectColor("C:\\shop")]);
  expect(home.querySelector(".tab-project-line")).toBeNull();
  expect(colors(grouped)).toEqual([projectColor("C:\\a"), "#123456"]);
});

test("no lines when the setting is off", () => {
  setAppearance({ projectLine: false });
  for (const item of bar()) expect(item.querySelector(".tab-project-line")).toBeNull();
});
