import { beforeEach, expect, test, vi } from "vitest";
import { dropTab, getDraft, moveDraft, setDraft, subscribe, unsaved } from "./drafts";

const draft = (text: string, original = "old") => ({ text, base: "1-3", original });
beforeEach(() => { for (const tab of ["t1", "t2"]) dropTab(tab); });

test("a draft is still there for the next view of the file", () => {
  expect(getDraft("t1", "C:\\a.ts")).toBeUndefined();
  setDraft("t1", "C:\\a.ts", draft("new"));
  expect(getDraft("t1", "C:\\a.ts")).toEqual({ text: "new", base: "1-3", original: "old" });
  setDraft("t1", "C:\\a.ts", draft("newer"));
  expect(getDraft("t1", "C:\\a.ts")!.text).toBe("newer");
  setDraft("t1", "C:\\a.ts", null);
  expect(getDraft("t1", "C:\\a.ts")).toBeUndefined();
});

test("text equal to the original is kept, and is not unsaved", () => {
  setDraft("t1", "/a", draft("old"));
  expect(getDraft("t1", "/a")).toBeDefined();
  expect(unsaved()).toEqual([]);
  setDraft("t1", "/a", draft(""));
  expect(unsaved()).toEqual([{ tab: "t1", path: "/a" }]);
});

test("two tabs with the same file have their own drafts", () => {
  setDraft("t1", "/a", draft("one"));
  setDraft("t2", "/a", draft("two"));
  setDraft("t2", "/b", draft("three"));
  expect(getDraft("t1", "/a")!.text).toBe("one");
  expect(getDraft("t2", "/a")!.text).toBe("two");
  expect(unsaved("t2")).toEqual([{ tab: "t2", path: "/a" }, { tab: "t2", path: "/b" }]);
  expect(unsaved()).toHaveLength(3);
  expect(unsaved("t3")).toEqual([]);
});

test("dropping a tab drops its drafts only", () => {
  setDraft("t1", "/a", draft("one"));
  setDraft("t2", "/a", draft("two"));
  dropTab("t1");
  expect(getDraft("t1", "/a")).toBeUndefined();
  expect(unsaved()).toEqual([{ tab: "t2", path: "/a" }]);
});

test("subscribers hear every change until they leave", () => {
  const heard = vi.fn();
  const leave = subscribe(heard);
  setDraft("t1", "/a", draft("one"));
  setDraft("t1", "/a", null);
  setDraft("t1", "/b", draft("two"));
  dropTab("t1");
  expect(heard).toHaveBeenCalledTimes(4);
  dropTab("t1");
  setDraft("t1", "/a", null);
  expect(heard).toHaveBeenCalledTimes(4);
  leave();
  setDraft("t1", "/a", draft("one"));
  expect(heard).toHaveBeenCalledTimes(4);
});

test("a renamed file takes its draft along", () => {
  setDraft("t", "a", { text: "x", base: "1", original: "" });
  moveDraft("t", "a", "b");
  moveDraft("t", "gone", "c");
  expect(unsaved("t")).toEqual([{ tab: "t", path: "b" }]);
  dropTab("t");
});
