// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; });

function mount() {
  const onConfirm = vi.fn(), onCancel = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<ConfirmDialog title="1 agent is still working" lines={["fix login"]} confirm="Close anyway" cancel="Keep open" danger onConfirm={onConfirm} onCancel={onCancel} />));
  const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent === text)!;
  return { onConfirm, onCancel, button, unmount: () => act(() => root.unmount()) };
}

test("an alert dialog, named by its title, that focuses the safe button", () => {
  const d = mount();
  const dialog = document.querySelector('[role="alertdialog"]')!;
  expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("1 agent is still working");
  expect(document.getElementById(dialog.getAttribute("aria-describedby")!)!.textContent).toBe("fix login");
  expect(document.activeElement).toBe(d.button("Keep open"));
});

test("Escape cancels, and goes no further", () => {
  const d = mount();
  const behind = vi.fn();
  document.addEventListener("keydown", behind);
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  document.removeEventListener("keydown", behind);
  expect(d.onCancel).toHaveBeenCalledTimes(1);
  expect(behind).not.toHaveBeenCalled();
  expect(d.onConfirm).not.toHaveBeenCalled();
});

test("the buttons and the backdrop answer", () => {
  const d = mount();
  act(() => d.button("Close anyway").click());
  expect(d.onConfirm).toHaveBeenCalledTimes(1);
  act(() => d.button("Keep open").click());
  act(() => { document.querySelector<HTMLElement>(".confirm-overlay")!.click(); });
  expect(d.onCancel).toHaveBeenCalledTimes(2);
  act(() => { document.querySelector<HTMLElement>(".settings-panel")!.click(); });
  expect(d.onCancel).toHaveBeenCalledTimes(2);
});

test("focus goes back where it was", () => {
  const terminal = document.body.appendChild(document.createElement("textarea"));
  terminal.focus();
  const d = mount();
  d.unmount();
  expect(document.activeElement).toBe(terminal);
});
