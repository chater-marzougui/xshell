import { expect, test } from "vitest";
import { indentOf } from "./indent";

test("Tab indents the way the file does", () => {
  expect(indentOf("all:\n\tmake\n")).toBe("\t");
  expect(indentOf("a\n    b\n        c\n")).toBe("    ");
  expect(indentOf("a\n  b\n    c\n")).toBe("  ");
  // The star of a block comment is not an indent.
  expect(indentOf("/**\n * x\n */\nf {\n    a\n}")).toBe("    ");
  expect(indentOf("no indent")).toBe("  ");
  expect(indentOf("")).toBe("  ");
});
