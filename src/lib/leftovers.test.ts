import { expect, test, vi } from "vitest";
import { afterClose, describeLeftover, type Leftover } from "./leftovers";

const left = (tab: string, over: Partial<Leftover> = {}): Leftover => ({ tab, names: ["node"], ports: [5173], folder: "C:\\work\\shop", ...over });

test("says what is running and where", () => {
  expect(describeLeftover(left("a"))).toEqual({ what: "node on port 5173", where: "shop" });
  expect(describeLeftover(left("a", { names: ["node", "python"], ports: [3000, 8000], folder: "/srv/api/" }))).toEqual({ what: "node, python on ports 3000, 8000", where: "api" });
  expect(describeLeftover(left("a", { names: ["tsc"], ports: [], folder: "" }))).toEqual({ what: "tsc", where: "" });
});

const run = (rounds: Leftover[][], mode: "ask" | "stop" | "keep") => {
  const list = vi.fn(async () => rounds.length > 1 ? rounds.shift()! : rounds[0]);
  const stop = vi.fn(async (_: string) => {});
  return { list, stop, done: afterClose(["a"], mode, { list, stop, wait: async () => {} }) };
};

test("asks only about the closed tab", async () => {
  const r = run([[left("a"), left("old")]], "ask");
  expect(await r.done).toEqual({ ask: ["a"], left: [left("a"), left("old")] });
  expect(r.stop).not.toHaveBeenCalled();
});
test("an agent that is slow to end is waited for", async () => {
  expect((await run([[], [left("a")]], "ask").done).ask).toEqual(["a"]);
});
test("nothing left, nothing asked", async () => {
  const r = run([[]], "ask");
  expect((await r.done).ask).toEqual([]);
  expect(r.list).toHaveBeenCalledTimes(2);
});
test("stops without asking when set to", async () => {
  const r = run([[left("a"), left("old")], [left("old")]], "stop");
  expect(await r.done).toEqual({ ask: [], left: [left("old")] });
  expect(r.stop.mock.calls).toEqual([["a"]]);
});
test("keeps without asking when set to", async () => {
  const r = run([[left("a")]], "keep");
  expect((await r.done).ask).toEqual([]);
  expect(r.stop).not.toHaveBeenCalled();
});
