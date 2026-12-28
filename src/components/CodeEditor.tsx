// CodeMirror for one file. Loaded when a file is edited for the first time.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorSelection, EditorState, Transaction, type StateEffect } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { tagHighlighter, tags as t } from "@lezer/highlight";
import { indentOf } from "../lib/indent";

export interface EditorApi { focus(): void; find(): void; topLine(): number }
// The undo steps, the cursor and the place, for when the file is shown again.
export interface EditorMemory { state: { doc: string }; scroll: StateEffect<unknown>; jumped?: number }

interface Props {
  path: string;
  value: string; // with LF
  place?: { top?: number; cursor?: number }; // lines to start at
  target?: { line: number; seq: number };
  memory: RefObject<EditorMemory | null>;
  api: RefObject<EditorApi | null>;
  onChange: (text: string) => void;
  onSelect: (lines: { start: number; end: number } | null) => void;
  onReady: () => void;
}

// The source view's colors.
const colors = syntaxHighlighting(tagHighlighter([
  { tag: [t.comment, t.quote], class: "hljs-comment" },
  { tag: [t.keyword, t.heading, t.tagName, t.modifier], class: "hljs-keyword" },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted], class: "hljs-string" },
  { tag: [t.number, t.bool, t.null, t.atom], class: "hljs-number" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], class: "hljs-title function_" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.name)], class: "hljs-type" },
  { tag: [t.attributeName, t.propertyName, t.special(t.variableName), t.link, t.url], class: "hljs-attr" },
  { tag: [t.meta, t.list, t.labelName], class: "hljs-meta" },
  { tag: t.angleBracket, class: "hljs-tag" },
  { tag: t.strong, class: "hljs-strong" },
  { tag: t.emphasis, class: "hljs-emphasis" },
]));

const fromOutside = Annotation.define<boolean>();
const lineStart = (state: EditorState, line: number) => state.doc.line(Math.max(1, Math.min(line, state.doc.lines))).from;

// Only what differs is replaced, so the cursor stays with its text. Where that text is gone, it stays on the same line number.
function replaceText(view: EditorView, text: string) {
  const { doc, selection } = view.state;
  const old = doc.toString();
  let from = 0, end = old.length, newEnd = text.length;
  while (from < end && from < newEnd && old[from] === text[from]) from++;
  while (end > from && newEnd > from && old[end - 1] === text[newEnd - 1]) { end--; newEnd--; }
  const { head } = selection.main, line = doc.lineAt(head);
  view.dispatch({ changes: { from, to: end, insert: text.slice(from, newEnd) }, annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)] });
  if (head <= from || head >= end) return;
  const now = view.state.doc.line(Math.min(line.number, view.state.doc.lines));
  view.dispatch({ selection: EditorSelection.cursor(Math.min(now.from + head - line.from, now.to)) });
}

export default function CodeEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  // What the page knows of the text.
  const known = useRef("");
  const jumped = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const { path, value, place, memory, api } = latest.current;
    const name = path.split(/[\\/]/).pop()!;
    const language = new Compartment();
    const extensions = [
      lineNumbers(), history(), search({ top: true }), colors, language.of([]),
      EditorState.tabSize.of(4), indentUnit.of(indentOf(value)),
      EditorView.contentAttributes.of({ "aria-label": name }),
      // Finding has the app's own keys.
      keymap.of([...searchKeymap.filter(k => k.key !== "Mod-f"), ...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          known.current = update.state.doc.toString();
          if (!update.transactions.some(tr => tr.annotation(fromOutside))) latest.current.onChange(known.current);
        }
        if (update.docChanged || update.selectionSet) {
          const { from, to, empty } = update.state.selection.main, { doc } = update.state;
          const last = doc.lineAt(to), start = doc.lineAt(from).number;
          // Selecting to the very start of a line does not include that line.
          latest.current.onSelect(empty ? null : { start, end: last.from === to && last.number > start ? last.number - 1 : last.number });
        }
      }),
    ];
    const kept = memory.current?.state.doc === value ? memory.current : null;
    let state = kept ? EditorState.fromJSON(kept.state, { extensions }, { history: historyField }) : EditorState.create({ doc: value, extensions });
    let scrollTo = kept?.scroll;
    // A jump made before does not come again.
    const target = memory.current && latest.current.target?.seq === memory.current.jumped ? undefined : latest.current.target;
    const top = target?.line ?? place?.top, cursor = target?.line ?? place?.cursor ?? top;
    if (cursor !== undefined) state = state.update({ selection: { anchor: lineStart(state, cursor) } }).state;
    if (top !== undefined) scrollTo = EditorView.scrollIntoView(lineStart(state, top), target ? { y: "center" } : { y: "start", yMargin: 0 });
    jumped.current = latest.current.target?.seq;
    known.current = value;
    const view = new EditorView({ state, scrollTo, parent: host.current! });
    viewRef.current = view;
    api.current = {
      focus: () => view.focus(),
      find: () => { openSearchPanel(view); },
      topLine: () => view.state.doc.lineAt(view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop - view.documentPadding.top) + 2).from).number,
    };
    const find = (n: string) => LanguageDescription.matchFilename(languages, n);
    // Only the colors: no closing tags or lists that write themselves.
    (find(name) ?? find(name.toLowerCase()))?.load().then(support => {
      if (viewRef.current === view) view.dispatch({ effects: language.reconfigure(support.language) });
    }, () => {});
    latest.current.onReady();
    return () => {
      memory.current = { state: view.state.toJSON({ history: historyField }), scroll: view.scrollSnapshot(), jumped: jumped.current };
      api.current = null;
      viewRef.current = null;
      view.destroy();
    };
  }, [props.path]);

  // Before anything can be typed over it.
  useLayoutEffect(() => {
    if (props.value !== known.current) replaceText(viewRef.current!, props.value);
  }, [props.value]);

  useEffect(() => {
    const { target } = props, view = viewRef.current!;
    if (!target || target.seq === jumped.current) return;
    jumped.current = target.seq;
    const at = lineStart(view.state, target.line);
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
  }, [props.target?.seq]);

  return <div className="code-editor selectable" ref={host} />;
}
