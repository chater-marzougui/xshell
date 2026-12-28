// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useBranchQuestion } from "./useBranchQuestion";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; });

function mount() {
  const switchTo = vi.fn(), answered = vi.fn(), blocking = vi.fn(() => true);
  window.confirm = blocking;
  let ask!: (branch: string, folder: string) => void;
  function Probe() {
    const q = useBranchQuestion(switchTo, answered);
    ask = q.ask;
    return <>{q.question}</>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<Probe />));
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const click = (text: string) => act(() => { [...document.querySelectorAll("button")].find(b => b.textContent === text)!.click(); });
  return { switchTo, answered, blocking, ask: (b: string) => act(() => ask(b, "C:\\p\\one")), dialog, click };
}

test("asks on the page, without blocking it, and switches on yes", () => {
  const q = mount();
  expect(q.dialog()).toBeNull();
  q.ask("feat/x");
  expect(q.blocking).not.toHaveBeenCalled();
  expect(q.dialog()!.textContent).toContain('Switch to "feat/x"?');
  expect(q.dialog()!.textContent).toContain("You have uncommitted changes.");
  expect(q.switchTo).not.toHaveBeenCalled();
  q.click("Switch");
  expect(q.switchTo.mock.calls).toEqual([["feat/x", "C:\\p\\one"]]);
  expect(q.answered).toHaveBeenCalledTimes(1);
  expect(q.dialog()).toBeNull();
});

test("Cancel switches nothing", () => {
  const q = mount();
  q.ask("main");
  q.click("Cancel");
  expect(q.switchTo).not.toHaveBeenCalled();
  expect(q.answered).toHaveBeenCalledTimes(1);
  expect(q.dialog()).toBeNull();
});
