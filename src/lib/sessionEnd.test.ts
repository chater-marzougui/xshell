import { expect, test } from "vitest";
import { endText } from "./sessionEnd";

test("an ordinary end needs no code, a failure shows it", () => {
  expect(endText(0)).toBe("Session ended");
  expect(endText(3)).toBe("Session ended with code 3");
  // Windows' own codes are known in hexadecimal: this one is Ctrl+C.
  expect(endText(-1073741510)).toBe("Session ended with code 0xC000013A");
});
