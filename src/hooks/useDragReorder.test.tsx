// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useDragReorder } from "./useDragReorder";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, under: Element | null, over: Element[];
const onReorder = vi.fn();
function List({ ghost }: { ghost?: string }) {
  const { onPointerDown } = useDragReorder({ items: ["a", "b"], direction: "horizontal", itemSelector: ".item[data-idx]", onReorder, ghost });
  return <>{["a", "b"].map((t, i) => <div key={t} data-idx={i} data-drag-id={t} id={`i${t}`} className="item" onPointerDown={e => onPointerDown(e, i)}><span className="head">head {t}</span><p>body</p></div>)}</>;
}
const show = (props = {}) => act(() => { root.render(<List {...props} />); });
const item = (t: string) => document.getElementById(`i${t}`)!;
const ghost = () => document.querySelector<HTMLElement>(".drag-ghost");
const fire = (type: string, x: number, y: number, on: EventTarget = window) => act(() => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })); });
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  under = null; over = []; onReorder.mockReset();
  document.elementFromPoint = () => under; document.elementsFromPoint = () => over;
  Element.prototype.getBoundingClientRect = () => ({ left: 100, top: 10, width: 80, height: 30, right: 180, bottom: 40 }) as DOMRect;
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

test("a copy of what is dragged stays under the mouse, where it was taken", () => {
  show();
  fire("pointerdown", 110, 20, item("a"));
  fire("pointermove", 113, 20);
  expect(ghost()).toBeNull(); // still a click
  fire("pointermove", 150, 25);
  expect(ghost()!.textContent).toContain("head a");
  expect(ghost()!.style.transform).toBe("translate(140px, 15px)");
  expect(ghost()!.style.width).toBe("80px");
  // It must not be found as an item, or as the dragged tab.
  expect(document.querySelectorAll("[data-idx], [data-drag-id]")).toHaveLength(4 - 2);
  expect(document.querySelectorAll("#ia")).toHaveLength(1);
  under = item("b");
  fire("pointermove", 175, 25);
  fire("pointerup", 175, 25);
  expect(ghost()).toBeNull();
  expect(onReorder).toHaveBeenCalledWith(["b", "a"], "a");
});
test("it makes room for the label of a tab over a pane, and goes when the list does", () => {
  show();
  fire("pointerdown", 110, 20, item("a"));
  const pane = document.body.appendChild(document.createElement("div"));
  pane.dataset.groupLeaf = "x"; over = [pane];
  fire("pointermove", 150, 300);
  expect(ghost()!.style.visibility).toBe("hidden");
  over = [];
  fire("pointermove", 150, 25);
  expect(ghost()!.style.visibility).toBe("");
  act(() => root.render(null));
  expect(ghost()).toBeNull();
});
test("only a part of the item can move", () => {
  show({ ghost: ".head" });
  fire("pointerdown", 110, 20, item("b"));
  fire("pointermove", 150, 25);
  expect(ghost()!.textContent).toBe("head b");
});
