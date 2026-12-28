import { useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { ArrowDown, ArrowUp, CaseSensitive, Regex, Search, X } from "lucide-react";
import { useActiveTheme } from "../hooks/useTheme";
import { findColors } from "../lib/themes";

// Find in the output of one terminal, scrollback included.
export function TerminalFind({ terminal, focusSeq, onClose }: { terminal: Terminal; focusSeq: number; onClose: () => void }) {
  const [query, setQuery] = useState(() => { const s = terminal.getSelection(); return s.includes("\n") ? "" : s; });
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [result, setResult] = useState({ index: -1, count: 0 });
  const [addon, setAddon] = useState<SearchAddon | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const search = new SearchAddon();
    terminal.loadAddon(search);
    const sub = search.onDidChangeResults(r => setResult({ index: r.resultIndex, count: r.resultCount }));
    setAddon(search);
    return () => { sub.dispose(); search.clearDecorations(); search.dispose(); };
  }, [terminal]);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, [focusSeq]);

  const badPattern = regex && (() => { try { new RegExp(query); return false; } catch { return true; } })();
  const { theme, accent } = useActiveTheme();
  const options: ISearchOptions = { caseSensitive, regex, decorations: findColors(theme, accent) };
  useEffect(() => {
    if (!addon) return;
    if (!query || badPattern) { addon.clearDecorations(); setResult({ index: -1, count: 0 }); return; }
    // The newest output is what people look for first.
    addon.findPrevious(query, { ...options, incremental: true });
  }, [addon, query, caseSensitive, regex, theme, accent]);

  const step = (back: boolean) => {
    if (!addon || !query || badPattern) return;
    if (back) addon.findPrevious(query, options); else addon.findNext(query, options);
  };
  const close = () => { terminal.clearSelection(); onClose(); };

  return (
    <div className="file-find terminal-find" role="search">
      <Search size={12} />
      <input ref={input} value={query} placeholder="Find in terminal" aria-label="Find in terminal" spellCheck={false}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" || e.key === "F3") { e.preventDefault(); e.stopPropagation(); step(e.key === "Enter" ? !e.shiftKey : e.shiftKey); }
          if (e.key === "Escape") { e.stopPropagation(); close(); }
        }} />
      <span className="file-find-count">{badPattern ? "Invalid pattern" : query && (result.count ? (result.index >= 0 ? `${result.index + 1} of ${result.count}` : `${result.count}+`) : "No matches")}</span>
      <button className={caseSensitive ? "active" : ""} aria-pressed={caseSensitive} onClick={() => setCaseSensitive(v => !v)} title="Match case"><CaseSensitive size={13} /></button>
      <button className={regex ? "active" : ""} aria-pressed={regex} onClick={() => setRegex(v => !v)} title="Regular expression"><Regex size={12} /></button>
      <button onClick={() => step(true)} disabled={!result.count} title="Previous, further up (Enter)" aria-label="Previous match"><ArrowUp size={12} /></button>
      <button onClick={() => step(false)} disabled={!result.count} title="Next, further down (Shift+Enter)" aria-label="Next match"><ArrowDown size={12} /></button>
      <button onClick={close} title="Close (Esc)" aria-label="Close find"><X size={12} /></button>
    </div>
  );
}
