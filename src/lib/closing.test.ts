import { expect, test } from "vitest";
import { closeQuestion, unsavedQuestion } from "./closing";

test("nothing in the way asks nothing", () => {
  expect(closeQuestion({ busy: [], unsaved: [] })).toBeNull();
});

test("one and two busy agents", () => {
  expect(closeQuestion({ busy: ["fix login"], unsaved: [] })).toEqual({ title: "1 agent is still working", lines: ["fix login"] });
  expect(closeQuestion({ busy: ["fix login", "cmd"], unsaved: [] })).toEqual({ title: "2 agents are still working", lines: ["fix login", "cmd"] });
});

test("unsaved files only", () => {
  expect(closeQuestion({ busy: [], unsaved: ["a.ts"] })).toEqual({ title: "1 file has unsaved changes", lines: ["a.ts"] });
  expect(closeQuestion({ busy: [], unsaved: ["a.ts", "b.ts"] })).toEqual({ title: "2 files have unsaved changes", lines: ["a.ts", "b.ts"] });
});

test("both are said, under one title", () => {
  expect(closeQuestion({ busy: ["fix login", "cmd"], unsaved: ["a.ts"] })).toEqual({
    title: "Close xshell?",
    lines: ["2 agents are still working: fix login, cmd", "1 file has unsaved changes: a.ts"],
  });
});

test("discarding names the file, or lists them", () => {
  expect(unsavedQuestion(["C:\\p\\a.ts"])).toEqual({ title: "a.ts has unsaved changes", lines: [] });
  expect(unsavedQuestion(["C:\\p\\a.ts", "/p/b.ts"])).toEqual({ title: "2 files have unsaved changes", lines: ["a.ts", "b.ts"] });
});
