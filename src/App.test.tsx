// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App";
import { dropTab, getDraft, setDraft, unsaved } from "./lib/drafts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).happyDOM.settings.enableIframePageLoading = true;
const shown = vi.hoisted(() => ({ bar: null as any, settings: {} as Record<string, unknown>, close: null as any, events: {} as Record<string, (e: { payload: any }) => void>, destroy: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (c: string) => /^(list|get_all|get_sessions)/.test(c) ? [] : {}), Channel: class {} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, fn: any) => { shown.events[name] = fn; return () => {}; } }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }) }));
vi.mock("@tauri-apps/api/window", () => ({ UserAttentionType: {}, getCurrentWindow: () => new Proxy({}, { get: (_, name) => name === "onCloseRequested" ? async (fn: unknown) => { shown.close = fn; return () => {}; } : name === "destroy" ? shown.destroy : async () => {} }) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async (key: string) => shown.settings[key], set: async () => {} }) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./hooks/useUpdateCheck", () => ({ useUpdateCheck: () => ({ loading: true }) }));
vi.mock("./hooks/useLeftovers", () => ({ useLeftovers: () => ({}) }));
vi.mock("./hooks/useRemoteNews", () => ({ useRemoteNews: () => ({ news: [], declined: [], decline: () => {} }) }));
vi.mock("./components/Leftovers", () => ({ LeftoverButton: () => null, LeftoverQuestion: () => null }));
vi.mock("./components/TabBar", () => ({ TabBar: (p: any) => { shown.bar = p; return null; } }));
vi.mock("./components/TerminalTab", () => ({ TerminalTab: () => null }));
vi.mock("./components/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("./components/HomeView", () => ({ HomeView: () => null }));
vi.mock("./components/SettingsView", () => ({ SettingsView: () => null }));
vi.mock("./components/TabSwitcher", () => ({ TabSwitcher: () => null }));

let root: Root;
const tab = (id: string, more = {}) => ({ id, type: "terminal", title: id, sessionId: `s-${id}`, projectPath: "C:\\p", projectName: "p", ...more });
const leaf = (tabId: string) => ({ kind: "leaf", tabId });
const write = (id: string, name: string, text = "mine") => act(() => setDraft(id, `C:\\p\\${name}`, { text, base: "1", original: "one", editing: true }));
const ids = () => shown.bar.tabs.map((t: any) => t.id);
const question = () => document.querySelector("[role=alertdialog]")?.textContent;
const answer = (text: string) => act(async () => { [...document.querySelectorAll("button")].find(b => b.textContent === text)!.click(); });
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 200)); });
const closeWindow = () => act(async () => { let stopped = false; await shown.close({ preventDefault: () => { stopped = true; } }); if (!stopped) await shown.destroy(); });

beforeEach(async () => {
  shown.destroy.mockClear();
  shown.settings = {
    open_tabs: [tab("a"), tab("b"), tab("g1", { groupId: "g" }), tab("g2", { groupId: "g" }), tab("g3", { groupId: "g" })],
    open_groups: [{ id: "g", name: "Group 1", layout: { kind: "split", direction: "col", ratio: 0.5, children: [leaf("g1"), { kind: "split", direction: "row", ratio: 0.5, children: [leaf("g2"), leaf("g3")] }] } }],
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<App />));
  await settle();
  expect(ids()).toEqual(["a", "b", "g1", "g2", "g3"]);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; for (const id of ["a", "b", "g1", "g2", "g3"]) dropTab(id); });

// The X, the menu and the quick actions all call this one.
test("closing a tab asks for its unsaved files, and only for its own", async () => {
  write("a", "one.ts");
  write("a", "two.ts");
  write("a", "clean.ts", "one");
  await act(async () => shown.bar.onCloseTab("b"));
  expect(question()).toBeUndefined();
  await act(async () => shown.bar.onCloseTab("a"));
  expect(question()).toBe("2 files have unsaved changesone.tstwo.tsKeep editingDiscard");
  await answer("Keep editing");
  await settle();
  expect(ids()).toContain("a");
  expect(unsaved("a")).toHaveLength(2);
  await act(async () => shown.bar.onCloseTab("a"));
  await answer("Discard");
  await settle();
  expect(ids()).not.toContain("a");
  expect(getDraft("a", "C:\\p\\clean.ts")).toBeUndefined();
  expect(unsaved()).toEqual([]);
});

test("closing a pane of a group asks", async () => {
  write("g2", "one.ts");
  const close = () => act(async () => document.querySelector("[data-group-leaf=g2] .group-pane-close")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await close();
  expect(question()).toContain("one.ts has unsaved changes");
  expect(ids()).toContain("g2");
  await answer("Keep editing");
  expect(ids()).toContain("g2");
  await close();
  await answer("Discard");
  expect(ids()).not.toContain("g2");
  expect(unsaved()).toEqual([]);
});

test("closing a group asks once for the files of all its panes", async () => {
  write("g1", "one.ts");
  write("g3", "three.ts");
  await act(async () => shown.bar.onCloseTab("g"));
  expect(question()).toContain("one.tsthree.ts");
  expect(ids()).toContain("g1");
  await answer("Discard");
  expect(ids()).toEqual(["a", "b"]);
  expect(unsaved()).toEqual([]);
});

test("closing the window names the unsaved files, also when it does not ask about agents", async () => {
  write("a", "one.ts");
  await closeWindow();
  expect(shown.destroy).not.toHaveBeenCalled();
  expect(question()).toContain("1 file has unsaved changesone.ts");
  await answer("Keep open");
  act(() => dropTab("a"));
  await closeWindow();
  expect(shown.destroy).toHaveBeenCalledTimes(1);
});

test("a tab that goes to another place on the page is moved, not put in again", async () => {
  const moved = vi.fn(function (this: Element, child: Node, before: Node | null) { this.insertBefore(child, before); });
  (Element.prototype as any).moveBefore = moved;
  // Closing a pane leaves two, in a layout without the split they were in.
  await act(async () => document.querySelector("[data-group-leaf=g2] .group-pane-close")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await settle();
  delete (Element.prototype as any).moveBefore;
  expect(moved).toHaveBeenCalled();
  for (const id of ["g1", "g3"]) expect(document.querySelector(`[data-terminal-slot=${id}] > .terminal-host`)).not.toBeNull();
});

test("closing the window while a file asks shows that question on top, with the keys", async () => {
  write("a", "one.ts");
  await act(async () => shown.bar.onCloseTab("a"));
  await closeWindow();
  const questions = () => [...document.querySelectorAll("[role=alertdialog]")].map(q => q.textContent);
  expect(questions()).toHaveLength(2);
  expect(questions()[1]).toContain("Keep openClose anyway");
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(questions()).toHaveLength(1);
  expect(questions()[0]).toContain("Keep editing");
});

const preview = (id: string) => {
  const body = document.querySelector(`[data-terminal-slot=${id}]`)!.appendChild(document.createElement("div"));
  body.className = "file-body";
  body.innerHTML = '<div class="file-frame"><iframe></iframe></div>';
  return body.querySelector("iframe")!;
};

test("a click in a preview makes its pane the active one", async () => {
  await act(async () => shown.bar.onSelectTab("g1"));
  const active = () => document.querySelector(".group-pane-active")!.getAttribute("data-group-leaf");
  expect(active()).toBe("g1");
  // The browser gives a clicked frame the focus without an event for the page.
  const frame = preview("g2");
  const focused = vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
  window.dispatchEvent(new Event("blur"));
  await settle();
  focused.mockRestore();
  expect(active()).toBe("g2");
});

test("keys that Rust saw in a preview are pressed in the page", async () => {
  preview("a").focus();
  const heard = vi.fn((e: KeyboardEvent) => e.key);
  window.addEventListener("keydown", heard);
  shown.events["frame-key"]({ payload: { vk: 0x4b, char: "k", ctrl: true, shift: false, alt: false, meta: false, repeat: false } });
  window.removeEventListener("keydown", heard);
  expect(heard.mock.results.map(r => r.value)).toEqual(["k"]);
});

test("the theme from before there were more themes is on <html>, and the terminal background stays", async () => {
  await act(async () => root.unmount());
  shown.settings = { theme: "light", terminal_bg_color: "#1c1c1b" };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<App />));
  await settle();
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.documentElement.style.getPropertyValue("--bg-surface")).toBe("#faf9f5");
});
