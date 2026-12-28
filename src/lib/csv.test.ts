import { expect, test } from "vitest";
import { parseCsv } from "./csv";

const rows = (text: string, path = "a.csv") => { const { header, rows } = parseCsv(text, path); return [header, ...rows]; };

test("separators, line breaks and quotes inside quotes", () => {
  expect(rows('a,b\r\n"1,5","two\r\nlines"\r\n"say ""hi""",\r\n')).toEqual([["a", "b"], ["1,5", "two\r\nlines"], ['say "hi"', ""]]);
});
test("LF, no last line break, a byte order mark and empty lines", () => {
  expect(rows("\uFEFFa,b\n\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  expect(rows("a\r1\r2")).toEqual([["a"], ["1"], ["2"]]);
});
test("Excel in French writes semicolons", () => {
  expect(rows('nom;"prix, en euros, net";ville\nThé;1,5;Paris')).toEqual([["nom", "prix, en euros, net", "ville"], ["Thé", "1,5", "Paris"]]);
});
test("tabs, by name or by the first line", () => {
  expect(rows("a,b\tc", "x.TSV")).toEqual([["a,b", "c"]]);
  expect(rows("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
});
test("a quote inside a plain field is just a quote", () => {
  expect(rows('size\n5" disk')).toEqual([["size"], ['5" disk']]);
});
test("only the first 2000 rows are kept, with the number of all", () => {
  const file = (n: number) => "h\n" + Array.from({ length: n }, (_, i) => i).join("\n");
  expect(parseCsv(file(2000), "a.csv")).toMatchObject({ total: 2000, rows: { length: 2000 } });
  const more = parseCsv(file(2001), "a.csv");
  expect(more.total).toBe(2001);
  expect(more.rows).toHaveLength(2000);
  expect(more.rows[1999]).toEqual(["1999"]);
});
test("an empty file", () => { expect(parseCsv("", "a.csv")).toEqual({ header: [], rows: [], total: 0 }); });
