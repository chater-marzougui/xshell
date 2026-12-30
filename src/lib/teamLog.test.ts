import { expect, test } from "vitest";
import { fill, lanes, record, renamed, unread, type Message } from "./teamLog";

const add = (log: Message[], from: string, to: string, text: string) => record(log, { at: 1, from, to, name: "shop", text });
test("messages are kept in order, up to a limit", () => {
  let log: Message[] = [];
  for (let i = 0; i < 250; i++) log = add(log, "you", "lead", `m${i}`);
  expect(log).toHaveLength(200);
  expect(log[199].text).toBe("m249");
  expect(add([], "lead", "a", "x".repeat(9000))[0].text).toHaveLength(4000);
});
test("an answer that is read twice is there once, unless it was asked again", () => {
  const log = add(add([], "lead", "a", "ready?"), "a", "lead", "yes");
  expect(add(log, "a", "lead", "yes")).toBe(log);
  expect(add(add(log, "lead", "a", "ready?"), "a", "lead", "yes")).toHaveLength(4);
  expect(add(add(log, "you", "a", "x"), "you", "a", "x")).toHaveLength(4); // the user may repeat themselves
});
test("what the user typed in a tab is filled in when it is known", () => {
  const log = add(add([], "you", "a", ""), "lead", "b", "");
  expect(unread(log, "a")).toBe(true);
  expect(fill(log, "a", '[Team "x"] from the lead')).toBe(log);
  expect(fill(log, "a", null)).toBe(log);
  const next = fill(log, "a", " hello ");
  expect(next[0].text).toBe("hello");
  expect(unread(next, "a")).toBe(false);
});
test("an agent keeps its lane in a new tab, and after it has left", () => {
  const log = renamed(add([], "lead", "a", "x"), "a", "b");
  expect(log[0].to).toBe("b");
  expect(lanes(log, [{ id: "b", name: "Shop" }]).map(l => l.name)).toEqual(["You", "Orchestrator", "Shop"]);
  expect(lanes(log, [])[2]).toEqual({ id: "b", name: "shop", gone: true });
});
