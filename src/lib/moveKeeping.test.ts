// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { moveInto } from "./moveKeeping";

const make = (on = document.body as Node | null) => { const el = document.createElement("div"); on?.appendChild(el); return el; };
const withMove = (el: HTMLElement) => Object.assign(el, { moveBefore: vi.fn((child: Node, before: Node | null) => { el.insertBefore(child, before); }) });
afterEach(() => { document.body.innerHTML = ""; });

test("on the page it is moved, which keeps its frames loaded", () => {
  const target = withMove(make()), first = make(target), host = make();
  moveInto(target, host);
  expect(target.moveBefore.mock.calls).toEqual([[host, null]]);
  expect([...target.children]).toEqual([first, host]);
});

test("a new one, or a place that is not on the page, gets it the old way", () => {
  const target = withMove(make()), fresh = make(null);
  moveInto(target, fresh);
  expect(fresh.parentElement).toBe(target);
  const off = withMove(make(null)), host = make();
  moveInto(off, host);
  expect(host.parentElement).toBe(off);
  expect(target.moveBefore).not.toHaveBeenCalled();
  expect(off.moveBefore).not.toHaveBeenCalled();
});

test("a webview without moveBefore still moves it", () => {
  const target = make(), host = make();
  expect("moveBefore" in target).toBe(false);
  moveInto(target, host);
  expect(host.parentElement).toBe(target);
});
