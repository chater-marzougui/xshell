import { expect, test } from "vitest";
import { tabToShowIn } from "./shownFile";
import type { Tab } from "../types";

const tab = (id: string, projectPath?: string, rest: Partial<Tab> = {}) => ({ id, type: "terminal", title: id, projectPath, ...rest }) as Tab;
const tabs = [tab("home"), tab("shop", "C:\\work\\shop"), tab("raw", "C:\\work\\shop", { shellMode: "raw" }), tab("codex", "C:\\work\\shop", { agent: "codex" }), tab("api", "C:\\work\\shop\\api", { agent: "codex" })];

test("the tab that asked shows the file, whichever is open", () => {
  expect(tabToShowIn(tabs, "api", { tab: "shop", cwd: "C:\\elsewhere", path: "x" })).toBe("shop");
});
test("without a tab it is the Codex chat of the innermost project the command ran in", () => {
  expect(tabToShowIn(tabs, null, { tab: null, cwd: "c:/work/shop/src", path: "x" })).toBe("codex");
  expect(tabToShowIn(tabs, null, { tab: null, cwd: "C:\\work\\shop\\api", path: "x" })).toBe("api");
  expect(tabToShowIn(tabs, null, { tab: null, cwd: "C:\\work\\shopping", path: "x" })).toBeNull();
});
test("of several the open one wins", () => {
  const two = [...tabs, tab("codex2", "C:\\work\\shop", { agent: "codex" })];
  expect(tabToShowIn(two, "codex2", { tab: null, cwd: "C:\\work\\shop", path: "x" })).toBe("codex2");
});
test("a tab without a project has no place for files", () => {
  expect(tabToShowIn(tabs, "home", { tab: "home", cwd: "C:\\", path: "x" })).toBeNull();
});
