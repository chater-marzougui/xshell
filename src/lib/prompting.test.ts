import { afterEach, beforeEach, expect, test, vi } from "vitest";
const busy = vi.hoisted(() => ({ now: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => busy.now) }));
import { acceptsText, hasUnsent, interrupt, receive, sendPrompt } from "./prompting";

let written: string[], unsent: boolean, marks: boolean, drawn: boolean, stop: () => void;
beforeEach(() => { vi.useFakeTimers(); written = []; unsent = false; marks = true; drawn = true; busy.now = true; stop = receive("t", { write: d => { written.push(d); }, unsent: () => unsent, pasteMarks: () => marks, drawn: () => drawn }); });
afterEach(() => { stop(); vi.useRealTimers(); });
const send = async (text: string, anyway?: boolean) => { const p = sendPrompt("t", text, anyway); await vi.runAllTimersAsync(); return p; };

test("a prompt is pasted, then sent with its own Enter", async () => {
  expect(await send("  first\r\nsecond ")).toBe("sent");
  expect(written).toEqual(["\x1b[200~first\nsecond\x1b[201~", "\r"]);
});
test("a program that knows no paste gets one line", async () => {
  marks = false;
  await send("first\nsecond");
  expect(written).toEqual(["first second", "\r"]);
});
test("nothing in the text can end the paste or press keys", async () => {
  await send("a\x1b[201~\r\x03b\x9b");
  expect(written[0]).toBe("\x1b[200~a[201~\nb\x1b[201~");
});
test("text the user has not sent is left alone, unless they say so", async () => {
  unsent = true;
  expect(hasUnsent("t")).toBe(true);
  expect(await send("x")).toBe("unsent");
  expect(written).toEqual([]);
  expect(await send("x", true)).toBe("sent");
});
test("never typed into a shell whose agent has ended, or a tab that is gone", async () => {
  busy.now = false;
  expect(await send("rm -rf x")).toBe("closed");
  expect(written).toEqual([]);
  expect(await sendPrompt("other", "x")).toBe("closed");
  expect(hasUnsent("other")).toBe(false);
  busy.now = true;
  expect(await send("  \n ")).toBe("empty");
});
test("prompts to one tab go one after the other", async () => {
  const both = Promise.all([sendPrompt("t", "one"), sendPrompt("t", "two")]);
  await vi.runAllTimersAsync();
  await both;
  expect(written.map(w => w.replace(/\x1b\[20[01]~/g, ""))).toEqual(["one", "\r", "two", "\r"]);
});
test("stopping presses Escape", () => { interrupt("t"); expect(written).toEqual(["\x1b"]); });
test("a screen accepts text a moment after it shows something", () => {
  marks = false;
  expect(acceptsText("t")).toBe(false);
  marks = true; drawn = false;
  expect(acceptsText("t")).toBe(false);
  vi.advanceTimersByTime(9000);
  expect(acceptsText("t")).toBe(false); // slow to start
  drawn = true;
  expect(acceptsText("t")).toBe(false);
  vi.advanceTimersByTime(2000);
  expect(acceptsText("t")).toBe(true);
  marks = false; // it has ended
  expect(acceptsText("t")).toBe(false);
  expect(acceptsText("other")).toBe(false);
});
