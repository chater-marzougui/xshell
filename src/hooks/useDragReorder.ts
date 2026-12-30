import { useEffect, useRef, useState } from "react";

interface Options<T> {
  items: T[];
  direction: "vertical" | "horizontal";
  itemSelector: string; // e.g. '.ds-item[data-idx]'
  onReorder: (newItems: T[], moved: T) => void;
  mark?: string; // the attribute with an item's place
  ghost?: string; // the part of the item that moves with the mouse; all of it by default
}

// A copy of the dragged item under the mouse. It is moved directly, without a render per step.
class Ghost {
  private el: HTMLElement;
  constructor(item: HTMLElement, private tab: boolean, private dx: number, private dy: number) {
    const { width, height } = item.getBoundingClientRect(), { font, color } = getComputedStyle(item);
    this.el = item.cloneNode(true) as HTMLElement;
    for (const e of [this.el, ...this.el.querySelectorAll("*")]) for (const name of ["id", "data-idx", "data-block", "data-drag-id"]) e.removeAttribute(name);
    this.el.classList.add("drag-ghost");
    this.el.setAttribute("aria-hidden", "true");
    Object.assign(this.el.style, { width: `${width}px`, height: `${height}px`, font, color });
    document.body.appendChild(this.el);
  }
  move(x: number, y: number) {
    this.el.style.transform = `translate(${x - this.dx}px, ${y - this.dy}px)`;
    // Over a pane, App shows a label for a tab, and where it would go.
    const label = this.tab && document.elementsFromPoint(x, y).some(e => (e as HTMLElement).dataset?.groupLeaf);
    this.el.style.visibility = label ? "hidden" : "";
  }
  remove() { this.el.remove(); }
}

export function useDragReorder<T>({ items, direction, itemSelector, onReorder, ghost, mark = "data-idx" }: Options<T>) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const stateRef = useRef<{ startIdx: number; startX: number; startY: number; dragging: boolean; item: HTMLElement | null } | null>(null);
  const ghostRef = useRef<Ghost | null>(null);
  useEffect(() => () => ghostRef.current?.remove(), []);

  const onPointerDown = (e: React.PointerEvent, idx: number) => {
    if (e.button !== 0) return; // left click only
    stateRef.current = { startIdx: idx, startX: e.clientX, startY: e.clientY, dragging: false, item: (e.target as Element).closest<HTMLElement>(itemSelector) };
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const s = stateRef.current;
      if (!s) return;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (!s.dragging && dist > 6) {
        s.dragging = true;
        setDragIdx(s.startIdx);
        document.body.style.cursor = "grabbing";
        const part = ghost ? s.item?.querySelector<HTMLElement>(ghost) : s.item;
        if (part) {
          const { left, top } = part.getBoundingClientRect();
          ghostRef.current?.remove();
          ghostRef.current = new Ghost(part, s.item!.hasAttribute("data-drag-id"), s.startX - left, s.startY - top);
        }
      }
      if (s.dragging) {
        ghostRef.current?.move(e.clientX, e.clientY);
        // Find the item under the pointer
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el) return;
        const item = (el as HTMLElement).closest(itemSelector);
        if (item) {
          const rect = item.getBoundingClientRect();
          const idx = parseInt(item.getAttribute(mark) || "-1", 10);
          if (idx >= 0) {
            // Determine insert position: before or after target based on pointer position
            const mid = direction === "vertical" ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
            const p = direction === "vertical" ? e.clientY : e.clientX;
            setOverIdx(p < mid ? idx : idx + 1);
          }
        } else {
          // Pointer is outside the list — clear so releasing there doesn't trigger a stale reorder.
          setOverIdx(null);
        }
      }
    };

    const onUp = () => {
      const s = stateRef.current;
      if (s?.dragging) {
        // Letting go is no click on what was dragged.
        const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, true), 0);
      }
      if (s?.dragging && dragIdx !== null && overIdx !== null) {
        let target = overIdx;
        if (target > dragIdx) target -= 1; // account for removal
        if (target !== dragIdx) {
          const newItems = [...items];
          const [moved] = newItems.splice(dragIdx, 1);
          newItems.splice(target, 0, moved);
          onReorder(newItems, moved);
        }
      }
      stateRef.current = null;
      ghostRef.current?.remove();
      ghostRef.current = null;
      document.body.style.cursor = "";
      setDragIdx(null);
      setOverIdx(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [items, dragIdx, overIdx, onReorder, itemSelector, direction, ghost, mark]);

  return { dragIdx, overIdx, onPointerDown };
}
