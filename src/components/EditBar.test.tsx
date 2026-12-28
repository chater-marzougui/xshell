// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { EditBar } from "./EditBar";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; });

function mount(props: Partial<ComponentProps<typeof EditBar>> = {}) {
  const calls = { onSave: vi.fn(), onDone: vi.fn(), onKeepMine: vi.fn(), onUseNew: vi.fn() };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const show = (next: Partial<ComponentProps<typeof EditBar>>) => act(() => root.render(<EditBar canSave={false} state="ok" {...calls} {...next} />));
  show(props);
  const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent === text);
  const notices = () => document.querySelector("[role=status]")!.textContent;
  return { ...calls, show, button, notices };
}

test("Save works only with something to save; Done always", () => {
  const bar = mount();
  expect(bar.button("Save")!.disabled).toBe(true);
  expect(bar.notices()).toBe("");
  act(() => bar.button("Done")!.click());
  expect(bar.onDone).toHaveBeenCalledTimes(1);
  bar.show({ canSave: true });
  act(() => bar.button("Save")!.click());
  expect(bar.onSave).toHaveBeenCalledTimes(1);
});

test("a file changed meanwhile asks which version to keep before it can be saved", () => {
  const bar = mount({ state: "changed" });
  expect(bar.notices()).toBe("This file was changed by another program.");
  expect(bar.button("Save")!.disabled).toBe(true);
  act(() => bar.button("Keep my version")!.click());
  expect(bar.onKeepMine).toHaveBeenCalledTimes(1);
  expect(bar.onUseNew).not.toHaveBeenCalled();
  act(() => bar.button("Use the new version")!.click());
  expect(bar.onUseNew).toHaveBeenCalledTimes(1);
  bar.show({ canSave: true });
  expect(bar.button("Keep my version")).toBeUndefined();
  expect(bar.button("Use the new version")).toBeUndefined();
});

test("a deleted file can be saved again, even without a change", () => {
  const bar = mount({ state: "deleted", canSave: true });
  expect(bar.notices()).toBe("This file was deleted. Save creates it again.");
  act(() => bar.button("Save")!.click());
  expect(bar.onSave).toHaveBeenCalledTimes(1);
  expect(bar.button("Keep my version")).toBeUndefined();
});

test("mixed line endings are announced with the one that will be used", () => {
  const bar = mount({ mixed: "crlf" });
  expect(bar.notices()).toBe("This file mixes line endings. Save makes them all CRLF.");
  bar.show({ mixed: "lf" });
  expect(bar.notices()).toBe("This file mixes line endings. Save makes them all LF.");
  bar.show({ mixed: "lf", state: "deleted" });
  expect(bar.notices()).toBe("This file was deleted. Save creates it again.");
  bar.show({ mixed: null });
  expect(bar.notices()).toBe("");
});

test("a failed save is an alert, and Save can be tried again", () => {
  const bar = mount({ canSave: true, error: "The disk is full" });
  expect(document.querySelector("[role=alert]")!.textContent).toBe("The disk is full");
  expect(bar.button("Save")!.disabled).toBe(false);
  bar.show({ canSave: true, error: null });
  expect(document.querySelector("[role=alert]")).toBeNull();
});

test("nothing can be saved or replaced twice while a save runs", () => {
  const bar = mount({ state: "changed", saving: true });
  for (const name of ["Saving…", "Keep my version", "Use the new version"]) expect(bar.button(name)!.disabled).toBe(true);
  bar.show({ state: "deleted", saving: true });
  expect(bar.button("Saving…")!.disabled).toBe(true);
});

test("with the editor closed there is no Done, but still Save", () => {
  const bar = mount({ canSave: true, onDone: undefined });
  expect(bar.button("Done")).toBeUndefined();
  expect(bar.button("Save")!.disabled).toBe(false);
});
