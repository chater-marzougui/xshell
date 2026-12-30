import { expect, test } from "vitest";
import { blocks, inOrder, withLeader, bundleAfterMove, bundleOf, gathered, nextColor, COLORS, putIn, used, type Bundle } from "./bundles";
import type { Tab } from "../types";

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, ...over });
const bundles: Bundle[] = [{ id: "x", name: "X", color: COLORS[0] }, { id: "y", name: "Y", color: COLORS[1] }];
const one = (id: string, bundleId?: string, over: Partial<Tab> = {}) => ({ kind: "tab" as const, id, tab: tab(id, { bundleId, ...over }) });
const split = { kind: "group" as const, id: "g" };
const tabs = [tab("s1", { groupId: "g", bundleId: "x" }), tab("s2", { groupId: "g" })];
const of = (e: any) => bundleOf(e, tabs, bundles);

test("a split view belongs to a bundle, a pinned tab and one of a lost bundle do not", () => {
  expect(of(one("a", "x"))).toBe("x");
  expect(of(split)).toBe("x");
  expect(of(one("a", "x", { pinned: true }))).toBeUndefined();
  expect(of(one("a", "gone"))).toBeUndefined();
});
test("the tabs of a bundle stand together, where its first one is", () => {
  const all = [one("a"), one("b", "x"), one("c"), one("d", "y"), split, one("e", "x"), one("f", "y")];
  expect(gathered(all, of).map(e => e.id)).toEqual(["a", "b", "g", "e", "c", "d", "f"]);
});
test("a tab dropped inside a bundle joins it, one dragged away leaves it", () => {
  const [a, b, c, d] = [one("a", "x"), one("b", "x"), one("c"), one("d", "y")];
  expect(bundleAfterMove([a, c, b, d], c, of)).toBe("x");
  expect(bundleAfterMove([a, b, c, d], c, of)).toBeUndefined(); // only next to it
  expect(bundleAfterMove([b, a, c, d], a, of)).toBe("x");
  expect(bundleAfterMove([b, c, a, d], a, of)).toBeUndefined();
  expect(bundleAfterMove([d, a, b, c], d, of)).toBe("y"); // its only tab
  expect(bundleAfterMove([a, d, b, c], d, of)).toBe("x");
});
test("putting in and taking out works for tabs and whole split views", () => {
  expect(putIn(tabs, "g", "y").map(t => t.bundleId)).toEqual(["y", "y"]);
  expect(putIn([tab("a"), tab("b")], "b", "x").map(t => t.bundleId)).toEqual([undefined, "x"]);
  expect(putIn([tab("a", { bundleId: "x" })], "a", undefined)[0].bundleId).toBeUndefined();
});
test("bundles without tabs are dropped, and nothing changes otherwise", () => {
  expect(used(bundles, tabs)).toEqual([bundles[0]]);
  const all = [tab("a", { bundleId: "x" }), tab("b", { bundleId: "y" })];
  expect(used(bundles, all)).toBe(bundles);
});
test("a new bundle gets a color that is not in use", () => {
  expect(nextColor(bundles)).toBe(COLORS[2]);
  expect(COLORS).toContain(nextColor(COLORS.map((color, i) => ({ id: `${i}`, name: "", color }))));
});
test("the lead of a team is not the lead of the next one it is dragged to", () => {
  const tabs = [{ id: "a", type: "terminal", title: "a", bundleId: "x", leads: true }] as any;
  expect(putIn(tabs, "a", "x")[0].leads).toBe(true);
  expect(putIn(tabs, "a", "y")[0].leads).toBeUndefined();
});
test("tabs take a new order in the places they have, the others stay", () => {
  const tabs = ["a", "x", "b", "c"].map(id => ({ id })) as Tab[];
  expect(inOrder(tabs, ["c", "a", "b"]).map(t => t.id)).toEqual(["c", "x", "a", "b"]);
  expect(inOrder(tabs, ["b", "gone", "a"]).map(t => t.id)).toEqual(["b", "x", "a", "c"]);
});
test("a bundle is moved as one piece", () => {
  const entries = ["a", "b", "c", "d"].map(id => ({ kind: "tab" as const, id, tab: { id } as Tab }));
  const of = (e: { id: string }) => ({ b: "x", c: "x" } as Record<string, string>)[e.id];
  expect(blocks(entries, of).map(b => b.map(e => e.id))).toEqual([["a"], ["b", "c"], ["d"]]);
  expect(blocks([], of)).toEqual([]);
});
test("a team has one lead", () => {
  const tabs = [{ id: "a", bundleId: "x", leads: true }, { id: "b", bundleId: "x" }, { id: "c", bundleId: "y", leads: true }] as Tab[];
  expect(withLeader(tabs, "x", "b").map(t => !!t.leads)).toEqual([false, true, true]);
  expect(withLeader(tabs, "x").map(t => !!t.leads)).toEqual([false, false, true]);
});
