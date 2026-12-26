// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import type { ILink } from "@xterm/xterm";
import { createTerminal } from "./createTerminal";
import { fileLinkProvider, fileUrlPath, findFileLinks } from "./fileLinks";

const found = (text: string) => findFileLinks(text).map(l => (l.line === undefined ? l.path : `${l.path}#${l.line}`));

describe("paths as tools print them", () => {
  test.each([
    ["error in src/App.tsx:42:7 here", "src/App.tsx#42"],
    ["● Update(src/lib/a.ts)", "src/lib/a.ts"],
    ["C:\\dev\\app\\a.cs(12,5): error CS1002", "C:\\dev\\app\\a.cs#12"],
    ["  --> src-tauri/src/lib.rs:10:3", "src-tauri/src/lib.rs#10"],
    ['  File "C:\\my app\\run.py", line 8, in <module>', "C:\\my app\\run.py#8"],
    ["see `docs/read me.md`", "docs/read me.md"],
    ["+++ b/src/x.ts", "b/src/x.ts"],
    ["app/(shop)/[id]/page.tsx:3", "app/(shop)/[id]/page.tsx#3"],
    ["at main.go#L15.", "main.go#15"],
    ["/c/dev/a.txt", "/c/dev/a.txt"],
    ["~/notes.md, ok", "~/notes.md"],
    ["(see README.md).", "README.md"],
    ["modified:   src/Makefile", "src/Makefile"],
    ["@src/a.ts#L10-20", "src/a.ts#10"],
  ])("%s", (text, path) => expect(found(text)).toEqual([path]));
  test("web addresses and plain words are left alone", () => {
    expect(found("https://example.com/a/b.html and hello, world")).toEqual([]);
  });
  test("several on one line", () => {
    expect(found("a.ts b/c.ts:2")).toEqual(["a.ts", "b/c.ts#2"]);
  });
});

describe("in the terminal", () => {
  const links = async (width: number, output: string, row: number, exists: (p: string) => string | null) => {
    const term = createTerminal({ allowProposedApi: true, cols: width, rows: 10 }, () => {});
    await new Promise<void>(r => term.write(output, r));
    const open = vi.fn();
    const provider = fileLinkProvider(term, { resolve: async ps => ps.map(exists), open });
    const got = await new Promise<ILink[] | undefined>(r => provider.provideLinks(row, r));
    return { got, open };
  };
  test("only real files become links, opened with Ctrl+click", async () => {
    const { got, open } = await links(80, "a.ts:3 b.ts", 1, p => (p === "a.ts" ? "/r/a.ts" : null));
    expect(got).toHaveLength(1);
    expect(got![0].range).toEqual({ start: { x: 1, y: 1 }, end: { x: 6, y: 1 } });
    got![0].activate(new MouseEvent("mouseup"), "");
    expect(open).not.toHaveBeenCalled();
    got![0].activate(new MouseEvent("mouseup", { ctrlKey: true }), "");
    expect(open).toHaveBeenCalledWith("/r/a.ts", 3);
  });
  test("a path wrapped over two rows is one link, found from either row", async () => {
    for (const row of [1, 2]) {
      const { got } = await links(10, "see src/long/name.ts:7", row, p => p);
      expect(got![0].range).toEqual({ start: { x: 5, y: 1 }, end: { x: 2, y: 3 } });
    }
  });
  test("wide characters before a path do not shift it", async () => {
    const { got } = await links(40, "漢字 é a.ts", 1, p => p);
    expect(got![0].range.start.x).toBe(8);
  });
});

test("file:// links become paths, network hosts do not", () => {
  expect(fileUrlPath("file:///C:/my%20app/a.ts")).toBe("C:/my app/a.ts");
  expect(fileUrlPath("file:///home/me/a.ts#L3")).toBe("/home/me/a.ts");
  expect(fileUrlPath("file://evil-host/share/a.ts")).toBeNull();
  expect(fileUrlPath("https://example.com")).toBeNull();
  expect(fileUrlPath("file:///%zz")).toBeNull();
});
