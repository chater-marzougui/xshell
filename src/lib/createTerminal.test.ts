// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { createTerminal, linkClicks, onAttention } from "./createTerminal";

const make = (open = vi.fn()) => createTerminal({ allowProposedApi: true }, open);
const write = (t: ReturnType<typeof make>, s: string) => new Promise<void>(r => t.write(s, r));

test("reports support for synchronized output (DEC 2026)", async () => {
  const term = make();
  const replies: string[] = [];
  term.onData(d => replies.push(d));
  await write(term, "\x1b[?2026$p");
  expect(replies).toEqual(["\x1b[?2026;2$y"]);
});

describe("OSC 8 links", () => {
  const activate = (mods: MouseEventInit) => {
    const open = vi.fn();
    make(open).options.linkHandler?.activate(new MouseEvent("mouseup", mods), "https://example.com", {} as never);
    return open;
  };
  test("open in the browser on Ctrl+click", () => {
    expect(activate({ ctrlKey: true })).toHaveBeenCalledWith("https://example.com");
  });
  test("a plain click uses our handler and does nothing", () => {
    expect(make().options.linkHandler).toBeTruthy();
    expect(activate({})).not.toHaveBeenCalled();
  });
});

describe("attention signals", () => {
  const count = async (s: string) => { const t = make(); const cb = vi.fn(); onAttention(t, cb); await write(t, s); return cb.mock.calls.length; };
  test.each([["bell", "\x07"], ["OSC 9", "\x1b]9;Approval requested\x07"], ["OSC 777", "\x1b]777;notify;t;b\x07"], ["OSC 99", "\x1b]99;;hi\x1b\\"]])("%s", async (_n, seq) => {
    expect(await count(seq)).toBe(1);
  });
  test("a program that asks what notifications the terminal knows, or closes one, is not attention", async () => {
    expect(await count("\x1b]99;i=opentui-notifications:p=?;\x1b\\\x1b]99;i=1:p=close;\x1b\\")).toBe(0);
  });
  test("progress (OSC 9;4) and cwd (OSC 9;9) reports are not attention", async () => {
    expect(await count("\x1b]9;4;1;50\x07\x1b]9;9;C:\\\x07")).toBe(0);
  });
});

describe("a Ctrl+click on a link is not also reported to the program, which may open it too", () => {
  const PRESS = "\x1b[<16;5;7M", RELEASE = "\x1b[<16;5;7m";
  test("press, drag and release are kept while over a link", () => {
    const links = linkClicks();
    links.hover();
    expect([PRESS, "\x1b[<48;6;7M", RELEASE].map(links.ours)).toEqual([true, true, true]);
    expect(links.ours(PRESS)).toBe(true);
    links.leave();
    expect(links.ours("\x1b[<0;9;9m")).toBe(true); // Ctrl was let go first
    expect(links.ours("\x1b[<0;9;9m")).toBe(false);
  });
  test("everything else reaches the program", () => {
    const links = linkClicks();
    expect(links.ours(PRESS)).toBe(false);
    links.hover();
    for (const data of ["\x1b[<0;5;7M", "\x1b[<0;5;7m", "\x1b[<35;5;7M", "\x1b[<64;5;7M", "a", "\r"]) expect(links.ours(data)).toBe(false);
  });
  test("OSC 8 links report the hover", () => {
    const links = linkClicks();
    const handler = createTerminal({ allowProposedApi: true }, () => {}, links).options.linkHandler!;
    handler.hover!({} as never, "", {} as never);
    expect(links.ours(PRESS)).toBe(true);
    links.ours(RELEASE);
    handler.leave!({} as never, "", {} as never);
    expect(links.ours(PRESS)).toBe(false);
  });
});
