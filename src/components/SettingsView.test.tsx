// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { SettingsView } from "./SettingsView";
import { setAppearance } from "../lib/appearance";

vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve({ stats_dir_present: false, stats_session_count: 0 })), Channel: class {} }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

async function behavior(userAgent: string, onSetKeepAwake = vi.fn(), extra: object = {}) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const props: any = { theme: "dark", terminalBgColor: "#000000", updateInfo: {}, keepAwake: true, onSetKeepAwake, ...extra };
  await act(async () => root.render(<SettingsView {...props} />));
  act(() => { [...host.querySelectorAll<HTMLElement>(".settings-nav-item")].find(e => e.textContent === "Behavior")!.click(); });
  return host;
}

test("the keep-awake setting is under While agents work, on Windows", async () => {
  const change = vi.fn();
  const host = await behavior("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", change);
  const row = [...host.querySelectorAll(".settings-row")].find(r => r.querySelector(".settings-row-title")?.textContent === "Keep the PC awake")!;
  expect(row.closest(".settings-section")!.querySelector(".settings-section-title")!.textContent).toBe("While agents work");
  expect(row.querySelector(".settings-row-desc")!.textContent).toBe("Windows doesn't go to sleep until the agents finish. The screen can still turn off.");
  const box = row.querySelector("input")!;
  expect(box.checked).toBe(true);
  expect(box.getAttribute("aria-label")).toBe("Keep the PC awake");
  act(() => box.click());
  expect(change).toHaveBeenCalledWith(false);
});

test("the keep-awake setting is not shown elsewhere", async () => {
  const host = await behavior("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
  expect(host.textContent).not.toContain("Keep the PC awake");
});

const rowNamed = (host: HTMLElement, title: string) => [...host.querySelectorAll(".settings-row")].find(r => r.querySelector(".settings-row-title")?.textContent === title)!;

test.each([
  ["Ask before closing xshell", "When an agent is still working. Closing ends it.", "While agents work", "askBeforeClosing", "onSetAskBeforeClosing"],
  ["Number on the taskbar icon", "How many tabs need you or have finished.", "Notifications", "taskbarBadge", "onSetTaskbarBadge"],
])("%s is in its section, on every platform", async (title, description, section, value, setter) => {
  for (const agent of ["Mozilla/5.0 (Windows NT 10.0)", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"]) {
    const change = vi.fn();
    const host = await behavior(agent, vi.fn(), { [value]: true, [setter]: change });
    const row = rowNamed(host, title);
    expect(row.closest(".settings-section")!.querySelector(".settings-section-title")!.textContent).toBe(section);
    expect(row.querySelector(".settings-row-desc")!.textContent).toBe(description);
    const box = row.querySelector("input")!;
    expect(box.checked).toBe(true);
    expect(box.getAttribute("aria-label")).toBe(title);
    act(() => box.click());
    expect(change).toHaveBeenCalledWith(false);
  }
});

test("the terminal background follows the theme until one is picked", async () => {
  setAppearance({ themeId: "nord" });
  const set = vi.fn();
  const open = async (terminalBgColor: string) => {
    const host = document.body.appendChild(document.createElement("div"));
    await act(async () => createRoot(host).render(<SettingsView {...{ terminalBgColor, onSetTerminalBgColor: set, updateInfo: {} } as any} />));
    act(() => { [...host.querySelectorAll<HTMLElement>(".settings-nav-item")].find(e => e.textContent === "Terminal")!.click(); });
    return rowNamed(host, "Background color");
  };
  // A stored default, whichever of the two, means none was picked.
  for (const stored of ["#1c1c1b", "#faf9f5"]) {
    const row = await open(stored);
    expect(row.querySelector("input")!.value).toBe("#2e3440");
    expect(row.querySelector("button")).toBeNull();
  }
  const row = await open("#002b36");
  expect(row.querySelector("input")!.value).toBe("#002b36");
  act(() => row.querySelector("button")!.click());
  expect(set).toHaveBeenCalledWith("#1c1c1b");
  setAppearance({ themeId: "dark" });
});

test("when idle agents sleep can be chosen, also in minutes of your own", async () => {
  const change = vi.fn(), sleep = { on: true, minutes: 60, pinned: true, keep: 1 };
  const host = await behavior("Windows", undefined, { idleSleep: sleep, onSetIdleSleep: change });
  const pick = (label: string, value: string) => act(() => { const el = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); });
  pick("Sleep after", "30");
  expect(change).toHaveBeenLastCalledWith({ ...sleep, minutes: 30 });
  pick("Always keep awake", "3");
  expect(change).toHaveBeenLastCalledWith({ ...sleep, keep: 3 });
  pick("Sleep after", "own");
  const own = host.querySelector<HTMLInputElement>("input[aria-label=Minutes]")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(own, "45"); own.dispatchEvent(new Event("input", { bubbles: true })); });
  act(() => { own.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(change).toHaveBeenLastCalledWith({ ...sleep, minutes: 45 });
  act(() => host.querySelector<HTMLInputElement>("input[aria-label='Pinned tabs too']")!.click());
  expect(change).toHaveBeenLastCalledWith({ ...sleep, pinned: false });
});
