import { expect, test } from "vitest";
import { Unsent } from "./unsent";

const after = (...chunks: string[]) => { const u = new Unsent(); for (const c of chunks) u.typed(c); return u.any; };
const paste = (t: string) => `\x1b[200~${t}\x1b[201~`;

test("typed or pasted text is unsent until Enter", () => {
  expect(after()).toBe(false);
  expect(after("h", "i")).toBe(true);
  expect(after("h", "i", "\r")).toBe(false);
  expect(after(paste("two\nlines"))).toBe(true);
  expect(after(paste("two\nlines"), "\r")).toBe(false);
  expect(after("a\r")).toBe(false);
  expect(after("a\rb")).toBe(true);
  expect(after("h", "\x03")).toBe(false); // Ctrl+C clears the line
});
test("a new line inside the prompt does not send it", () => {
  expect(after("a", "\x1b\r")).toBe(true);
  expect(after("a", "\n")).toBe(true);
  expect(after("a", "\\", "\r")).toBe(true);
  expect(after("a", "\x1b[13;2u")).toBe(true);
});
test("erasing everything leaves nothing, but not after moving in the text", () => {
  expect(after("a", "b", "\x7f")).toBe(true);
  expect(after("a", "b", "\x7f", "\x7f", "\x7f")).toBe(false);
  expect(after("😀", "\x7f")).toBe(false);
  expect(after("a", "b", "\x1b[H", "\x7f", "\x7f")).toBe(true);
  expect(after("a", "b", "\x1b[D", "\x7f", "\x7f")).toBe(true);
});
test("an earlier prompt that was called up counts", () => {
  expect(after("\x1b[A")).toBe(true);
  expect(after("\x1bOA")).toBe(true);
  expect(after("\x12")).toBe(true);
  expect(after("\x1b[A", "\r")).toBe(false);
});
test("what the terminal itself answers, the mouse and other keys do not count", () => {
  for (const data of ["\x1b[I", "\x1b[O", "\x1b[<0;12;3M", "\x1b[<64;12;3m", "\x1b[M #$", "\x1b[?1;2c", "\x1b[>0;276;0c", "\x1b[12;40R", "\x1b[?2026;2$y", "\x1b]11;rgb:1414/1414/1313\x1b\\", "\x1b]7501;?\x07", "\x1bP>|xterm\x1b\\", "\x1b", "\x1b[C", "\x1b[5~", "\x1bOP", "\t", "\x0f"]) expect([data, after(data)]).toEqual([data, false]);
});
test("answers to a question are not text", () => {
  const u = new Unsent();
  u.typed("1", true); u.typed("\x1b[B", true);
  expect(u.any).toBe(false);
  u.typed("a"); u.typed("1", true);
  expect(u.any).toBe(true);
});
