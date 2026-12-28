import { beforeEach, expect, test, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { dropTab, getDraft, unsaved } from "./drafts";
import { canSave, diskOf, keepMine, saveDraft, seeDisk, startEdit, stopEdit, typed, takeTheirs, type TextView } from "./fileEdit";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const save = vi.mocked(invoke);
const T = "tab", P = "C:\\p\\a.txt";
const view = (text: string, version: string, more: Partial<TextView> = {}): TextView => ({ kind: "text", text, version, editable: true, reason: null, eol: "lf", encoding: "utf8", ...more });
const see = (text: string, version: string, more?: Partial<TextView>) => seeDisk(T, P, diskOf(view(text, version, more)));
const gone = () => seeDisk(T, P, { missing: true });
const draft = () => getDraft(T, P)!;
const start = (text = "one", more?: Partial<TextView>) => startEdit(T, P, view(text, "1", more));

beforeEach(() => { dropTab(T); save.mockReset().mockResolvedValue("2"); });

test("the text is edited with one kind of line break, and is not unsaved by that", () => {
  start("a\r\nb\rc\n", { eol: "mixed", encoding: "utf8bom" });
  expect(draft()).toMatchObject({ text: "a\nb\nc\n", base: "1", editing: true });
  expect(unsaved(T)).toEqual([]);
});

test("a mixed file gets the more common ending, LF on a tie", () => {
  for (const [text, eol] of [["a\r\nb\r\nc\n", "crlf"], ["a\r\nb\n", "lf"], ["a\rb", "lf"]] as const) {
    dropTab(T);
    start(text, { eol: "mixed" });
    expect(draft()).toMatchObject({ mixed: true, format: { eol } });
  }
});

test("there is something to save with unsaved text, or when the file is gone, but not twice at once", () => {
  start();
  expect(canSave(draft())).toBe(false);
  typed(T, P, "mine");
  expect(canSave(draft())).toBe(true);
  expect(canSave({ ...draft(), saving: 1 })).toBe(false);
  expect(canSave({ ...draft(), gone: true, saving: 1 })).toBe(false);
});

test("without unsaved text the new version is taken", () => {
  start();
  see("two\r\n", "2", { eol: "crlf" });
  expect(draft()).toMatchObject({ text: "two\n", original: "two\n", base: "2", editing: true, format: { eol: "crlf" } });
  expect(draft().theirs).toBeUndefined();
});

test("with unsaved text nothing is overwritten and nothing can be saved until the user chose", async () => {
  start();
  typed(T, P, "mine");
  see("theirs", "2");
  expect(draft()).toMatchObject({ text: "mine", base: "1", theirs: { version: "2" } });
  expect(canSave(draft())).toBe(false);
  await saveDraft(T, P);
  expect(save).not.toHaveBeenCalled();
});

test("keeping mine saves over the version that was seen, not over a later one", async () => {
  start();
  typed(T, P, "mine");
  see("theirs", "2");
  see("theirs again", "3");
  keepMine(T, P);
  expect(draft()).toMatchObject({ text: "mine", original: "theirs again", base: "3" });
  save.mockRejectedValueOnce("changed");
  await saveDraft(T, P);
  expect(save).toHaveBeenCalledWith("save_file", { path: P, text: "mine", base: "3", format: { encoding: "utf8", eol: "lf" } });
  expect(draft()).toMatchObject({ text: "mine", saving: 0, error: null });
  see("a fourth", "4");
  expect(draft().theirs).toBeDefined();
});

test("using the new version drops the draft", () => {
  start();
  typed(T, P, "mine");
  see("theirs", "2");
  takeTheirs(T, P);
  expect(draft()).toMatchObject({ text: "theirs", base: "2", editing: true });
  expect(unsaved(T)).toEqual([]);
});

test("the same change made by both is no question", () => {
  start();
  typed(T, P, "same");
  see("same", "2");
  expect(draft().theirs).toBeUndefined();
  expect(unsaved(T)).toEqual([]);
});

test("undoing everything takes the new version", () => {
  start();
  typed(T, P, "mine");
  see("theirs", "2");
  typed(T, P, "one");
  see("theirs", "2");
  expect(draft()).toMatchObject({ text: "theirs", base: "2" });
});

test("a new version that is no text ends a clean edit and never touches unsaved text", () => {
  start();
  seeDisk(T, P, { version: "2", text: null });
  expect(getDraft(T, P)).toBeUndefined();
  start();
  typed(T, P, "mine");
  seeDisk(T, P, { version: "2", text: null });
  expect(draft().text).toBe("mine");
  keepMine(T, P);
  expect(draft()).toMatchObject({ text: "mine", base: "2" });
  expect(unsaved(T)).toHaveLength(1);
});

test("a deleted file is made again in its own format, even without a change", async () => {
  start("a\r\n", { eol: "crlf", encoding: "utf16le" });
  gone();
  expect(canSave(draft())).toBe(true);
  await saveDraft(T, P);
  expect(save).toHaveBeenCalledWith("save_file", { path: P, text: "a\n", base: "deleted", format: { encoding: "utf16le", eol: "crlf" } });
  expect(draft()).toMatchObject({ gone: false, base: "2" });
});

test("a deleted file that comes back is a new version", () => {
  start();
  typed(T, P, "mine");
  gone();
  see("theirs", "2");
  expect(draft()).toMatchObject({ text: "mine", gone: false, theirs: { version: "2" } });
  gone();
  see("one", "1");
  expect(draft()).toMatchObject({ gone: false, base: "1" });
  expect(draft().theirs).toBeUndefined();
});

test("typing during a save stays unsaved, and a save runs once", async () => {
  let done!: (version: string) => void;
  save.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
  start();
  typed(T, P, "mine");
  const first = saveDraft(T, P);
  await saveDraft(T, P);
  typed(T, P, "mine, more");
  see("mine", "2"); // read while the save runs
  expect(draft()).toMatchObject({ text: "mine, more", base: "1", saving: expect.any(Number) });
  done("2");
  await first;
  expect(save).toHaveBeenCalledTimes(1);
  expect(draft()).toMatchObject({ text: "mine, more", original: "mine", base: "2", saving: 0 });
  expect(unsaved(T)).toHaveLength(1);
});

test("a failed save says why and keeps the text", async () => {
  start();
  typed(T, P, "mine");
  save.mockRejectedValueOnce("This file is read-only.");
  await saveDraft(T, P);
  expect(draft()).toMatchObject({ text: "mine", error: "This file is read-only.", saving: 0 });
  await saveDraft(T, P);
  expect(draft().error).toBeNull();
});

test("a save that ends after the draft was discarded brings nothing back, nor touches a new one", async () => {
  let done!: (version: string) => void;
  save.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
  start();
  typed(T, P, "mine");
  const saving = saveDraft(T, P);
  dropTab(T);
  start();
  typed(T, P, "new");
  done("2");
  await saving;
  expect(draft()).toMatchObject({ text: "new", base: "1", original: "one" });
});

test("Done keeps unsaved text as a draft and lets go of the rest", async () => {
  start();
  stopEdit(T, P);
  expect(getDraft(T, P)).toBeUndefined();
  start();
  typed(T, P, "mine");
  stopEdit(T, P);
  expect(draft()).toMatchObject({ text: "mine", editing: false });
  startEdit(T, P, view("newer", "9"));
  expect(draft()).toMatchObject({ text: "mine", base: "1", editing: true });
  stopEdit(T, P);
  await saveDraft(T, P);
  expect(getDraft(T, P)).toBeUndefined();
});

test("an unchanged text is worked through once", () => {
  const same = view("a\r\nb", "1");
  expect(diskOf(same)).toBe(diskOf(same));
});

test("a save tells the view what is on disk now, before the draft goes", async () => {
  start("a\r\n", { eol: "crlf" });
  typed(T, P, "mine\n");
  stopEdit(T, P);
  const saved = vi.fn(() => expect(getDraft(T, P)).toBeDefined());
  await saveDraft(T, P, saved);
  expect(saved).toHaveBeenCalledExactlyOnceWith({ kind: "text", text: "mine\n", version: "2", editable: true, reason: null, eol: "crlf", encoding: "utf8" });
  expect(getDraft(T, P)).toBeUndefined();
});
