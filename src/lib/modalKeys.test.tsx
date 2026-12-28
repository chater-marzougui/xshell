// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TabSwitcher } from "../components/TabSwitcher";
import { useTabShortcuts } from "../hooks/useTabShortcuts";
import type { Tab } from "../types";
import { matches, SHORTCUTS } from "./shortcuts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tabs: Tab[] = [{ id: "a", type: "terminal", title: "A", lastActiveAt: 2 }, { id: "b", type: "terminal", title: "B", lastActiveAt: 1 }];
const cleanups: (() => void)[] = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); document.body.innerHTML = ""; vi.useRealTimers(); });

// The app as far as keys go: shortcuts that listened first, the switcher, a terminal and maybe a question.
function open() {
  const acted = vi.fn(), slot = vi.fn(), typed = vi.fn(), cancel = vi.fn(), selected = vi.fn();
  const shortcuts = (e: KeyboardEvent) => { if (SHORTCUTS.some(s => s.id !== "recentTab" && matches(s.id, e))) acted(); };
  window.addEventListener("keydown", shortcuts, true); // like TabBar and TerminalTab
  cleanups.push(() => window.removeEventListener("keydown", shortcuts, true));
  function App({ asking }: { asking: boolean }) {
    useTabShortcuts(["a", "b"], slot, false);
    return (<>
      <TabSwitcher entries={tabs.map(t => ({ kind: "tab", id: t.id, tab: t }))} tabs={tabs} activeTabId="a" tabStatus={{}} projectIcons={{}} onSelect={selected} />
      {asking && <ConfirmDialog title="Sure?" confirm="Yes" cancel="No" onConfirm={() => {}} onCancel={cancel} />}
    </>);
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const terminal = document.body.appendChild(document.createElement("textarea"));
  terminal.addEventListener("keydown", typed);
  const render = (asking: boolean) => act(() => root.render(<App asking={asking} />));
  render(false);
  cleanups.push(() => act(() => root.unmount()));
  const press = (key: string, mods: KeyboardEventInit = {}, target: EventTarget = document.activeElement ?? terminal) => {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods });
    act(() => { target.dispatchEvent(ev); });
    return ev;
  };
  const others = () => [
    press("k", { ctrlKey: true }), press("F", { ctrlKey: true, shiftKey: true }), press("1", { altKey: true, code: "Digit1" }),
  ];
  const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent === text)!;
  return { acted, slot, typed, cancel, selected, terminal, render, press, others, button };
}

test("under a question no shortcut acts and nothing reaches the terminal", () => {
  const app = open();
  app.render(true);
  for (const from of [app.button("No"), app.terminal]) {
    from.focus();
    const sent = [...app.others(), app.press("Tab", { ctrlKey: true }), app.press("a"), app.press("c", { ctrlKey: true })];
    expect(sent.map(e => e.defaultPrevented)).toEqual(sent.map(() => true));
  }
  act(() => { vi.advanceTimersByTime(200); });
  expect(document.querySelector("[role=listbox]")).toBeNull();
  expect(app.acted).not.toHaveBeenCalled();
  expect(app.slot).not.toHaveBeenCalled();
  expect(app.typed).not.toHaveBeenCalled();
});

test("in a question Tab goes round the buttons, Enter and Space press, Escape says no", () => {
  const app = open();
  app.render(true);
  expect(document.activeElement).toBe(app.button("No"));
  app.press("Tab");
  expect(document.activeElement).toBe(app.button("Yes"));
  app.press("Tab");
  expect(document.activeElement).toBe(app.button("No"));
  app.press("Tab", { shiftKey: true });
  expect(document.activeElement).toBe(app.button("Yes"));
  expect(app.press("Enter").defaultPrevented).toBe(false);
  expect(app.press(" ").defaultPrevented).toBe(false);
  expect(app.press("Enter", {}, app.terminal).defaultPrevented).toBe(false);
  app.terminal.focus();
  expect(app.press("Enter").defaultPrevented).toBe(true);
  expect(app.press("F4", { altKey: true }).defaultPrevented).toBe(false); // the window can still be closed
  app.press("Escape");
  expect(app.cancel).toHaveBeenCalledTimes(1);
  expect(app.typed).not.toHaveBeenCalled();
});

test("once the question is gone the keys work again", () => {
  const app = open();
  app.render(true);
  app.render(false);
  app.terminal.focus();
  app.others();
  expect(app.acted).toHaveBeenCalledTimes(2);
  expect(app.slot).toHaveBeenCalledWith("a");
});

test("over the Ctrl+Tab list no other shortcut acts, also before it shows", () => {
  const app = open();
  app.terminal.focus();
  app.press("Tab", { ctrlKey: true });
  app.others();
  act(() => { vi.advanceTimersByTime(200); });
  app.others();
  expect(app.acted).not.toHaveBeenCalled();
  expect(app.slot).not.toHaveBeenCalled();
  expect(app.typed).not.toHaveBeenCalled();
  app.press("Escape");
  app.others();
  expect(app.acted).toHaveBeenCalledTimes(2);
});
