import { expect, test } from "vitest";
import { parseNotebook } from "./notebook";

const book = (cells: unknown[], metadata = {}) => JSON.stringify({ nbformat: 4, metadata, cells });
const outputs = (...list: unknown[]) => parseNotebook(book([{ cell_type: "code", source: "", outputs: list }])).cells[0].outputs;

test("sources are a list or a string", () => {
  const { cells, language } = parseNotebook(book([
    { cell_type: "markdown", source: ["# Hi\n", "there"] },
    { cell_type: "code", execution_count: 3, source: "print(1)", outputs: [] },
    { cell_type: "raw", source: "x" },
  ], { language_info: { name: "R" } }));
  expect(language).toBe("r");
  expect(cells).toEqual([
    { kind: "markdown", source: "# Hi\nthere", count: null, outputs: [] },
    { kind: "code", source: "print(1)", count: 3, outputs: [] },
    { kind: "raw", source: "x", count: null, outputs: [] },
  ]);
});
test("without a language it is Python", () => { expect(parseNotebook(book([])).language).toBe("python"); });
test("printed text and errors, without colour codes", () => {
  expect(outputs({ output_type: "stream", name: "stderr", text: ["a\n", "\u001b[31mb\u001b[0m"] })).toEqual([{ kind: "text", text: "a\nb" }]);
  expect(outputs({ output_type: "error", ename: "ValueError", evalue: "bad", traceback: ["\u001b[0;31mTraceback", "ValueError: bad"] })).toEqual([{ kind: "error", text: "Traceback\nValueError: bad" }]);
  expect(outputs({ output_type: "error", ename: "ValueError", evalue: "bad", traceback: [] })).toEqual([{ kind: "error", text: "ValueError: bad" }]);
});
test("a picture before HTML before text", () => {
  const data = { "text/plain": ["<Figure>"], "text/html": "<b>x</b>", "image/png": "iVBO\nRw0=\n" };
  expect(outputs({ output_type: "display_data", data })).toEqual([{ kind: "image", src: "data:image/png;base64,iVBORw0=" }]);
  expect(outputs({ output_type: "execute_result", data: { "image/jpeg": ["/9j/", "4AA="] } })).toEqual([{ kind: "image", src: "data:image/jpeg;base64,/9j/4AA=" }]);
  expect(outputs({ output_type: "execute_result", data: { ...data, "image/png": undefined } })).toEqual([{ kind: "html", html: "<b>x</b>", text: "<Figure>" }]);
  expect(outputs({ output_type: "execute_result", data: { "text/markdown": "*a*", "text/plain": "a" } })).toEqual([{ kind: "markdown", text: "*a*" }]);
  expect(outputs({ output_type: "execute_result", data: { "text/plain": "7" } })).toEqual([{ kind: "text", text: "7" }]);
});
test("outputs nobody can show are left out", () => {
  expect(outputs({ output_type: "display_data", data: { "application/javascript": "alert(1)" } }, { output_type: "display_data" }, null)).toEqual([]);
});
test.each(["{", "null", "[]", "{}", '{"cells":3}', '{"worksheets":[]}'])("%s is not a notebook", text => { expect(() => parseNotebook(text)).toThrow(); });
test("odd cells do not break the rest", () => {
  expect(parseNotebook(book([null, 3, { cell_type: "code", source: 5, outputs: "x" }])).cells).toEqual([{ kind: "code", source: "", count: null, outputs: [] }]);
});
