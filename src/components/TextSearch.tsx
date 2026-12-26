import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { CaseSensitive, ChevronRight, Ellipsis, FolderX, Regex, Search, WholeWord, X } from "lucide-react";
import { fileIconUrl } from "../lib/fileIcons";
import { snippetStart } from "../lib/snippet";
import { countMatches, mergeFiles, refreshDelay, sameResults, type FileMatches, type LineMatch } from "../lib/textResults";

const DEBOUNCE_MS = 150;
// Rows are added as the list is scrolled: drawing thousands at once would freeze the app.
const GROUPS_PER_PAGE = 40;
const MATCHES_PER_FILE = 50;

type OpenMatch = (path: string, opts: { line: number; keep?: boolean }) => void;

function MatchLine({ match }: { match: LineMatch }) {
  const cut = snippetStart(match.text, match.ranges[0]?.[0] ?? 0);
  const parts: React.ReactNode[] = match.text.slice(0, cut).trim() ? ["…"] : [];
  let at = cut;
  match.ranges.forEach(([start, end], i) => {
    parts.push(match.text.slice(at, start), <mark key={i}>{match.text.slice(start, end)}</mark>);
    at = end;
  });
  parts.push(match.text.slice(at));
  return <span className="text-hit-line">{parts}</span>;
}

const FileGroup = memo(function FileGroup({ file, open, onToggle, onOpen }: { file: FileMatches; open: boolean; onToggle: (path: string) => void; onOpen: OpenMatch }) {
  const name = file.rel.split("/").pop()!;
  const [shown, setShown] = useState(MATCHES_PER_FILE);
  const hidden = file.matches.length - shown;
  return (
    <div className="text-hit-file">
      <div className="file-row" title={file.path} onClick={() => onToggle(file.path)}>
        <span className="file-chev"><ChevronRight size={12} className={open ? "open" : ""} /></span>
        <img className="file-icon" src={fileIconUrl(name)} alt="" draggable={false} />
        <span className="file-name">{name}</span>
        <span className="file-row-sub">{file.rel.slice(0, -name.length - 1)}</span>
        <span className="text-hit-count">{countMatches([file])}</span>
      </div>
      {open && file.matches.slice(0, shown).map(m => (
        <div key={m.line} className="text-hit" onClick={() => onOpen(file.path, { line: m.line })} onDoubleClick={() => onOpen(file.path, { line: m.line, keep: true })}>
          <span className="text-hit-no">{m.line}</span>
          <MatchLine match={m} />
        </div>
      ))}
      {open && hidden > 0 && <button className="text-hit-more" onClick={() => setShown(n => n + 500)}>Show {Math.min(hidden, 500).toLocaleString()} more</button>}
    </div>
  );
});

interface Props {
  searchId: string;
  root: string;
  visible: boolean;
  focusSeq: number;
  includeIgnored: boolean;
  onIncludeIgnoredChange: (include: boolean) => void;
  onOpen: OpenMatch;
}

export function TextSearch({ searchId, root, visible, focusSeq, includeIgnored, onIncludeIgnoredChange, onOpen }: Props) {
  const [text, setText] = useState("");
  const [options, setOptions] = useState({ match_case: false, whole_word: false, regex: false });
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [files, setFiles] = useState<FileMatches[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState(1);
  const shownGroups = pages * GROUPS_PER_PAGE;
  const endRef = useRef<HTMLDivElement>(null);
  const hasMore = !!files && files.length > shownGroups;
  useEffect(() => {
    if (!hasMore || !endRef.current) return;
    const observer = new IntersectionObserver(([e]) => { if (e.isIntersecting) setPages(n => n + 1); }, { rootMargin: "600px" });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [hasMore, pages]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => { if (visible) { inputRef.current?.focus(); inputRef.current?.select(); } }, [visible, focusSeq]);

  // An empty query cancels whatever still runs for this id.
  const cancel = useCallback(() => { invoke("find_text", { searchId, root: "", query: {}, onFiles: new Channel() }).catch(() => {}); }, [searchId]);
  useEffect(() => cancel, [cancel]);

  useEffect(() => {
    if (!text) { cancel(); setFiles(null); setError(null); setBusy(false); return; }
    let current = true;
    let timer: number;
    const query = { ...options, text, include, exclude, include_ignored: includeIgnored };

    // `live` shows results as they come; a refresh swaps them in at the end, if they changed.
    const search = async (live: boolean) => {
      const started = performance.now();
      let found: FileMatches[] = [];
      const onFiles = new Channel<FileMatches[]>();
      onFiles.onmessage = batch => {
        found = mergeFiles(found, batch);
        if (current && live) setFiles(found);
      };
      try {
        const cut = await invoke<boolean>("find_text", { searchId, root, query, onFiles });
        if (!current) return;
        setFiles(prev => (prev && sameResults(prev, found) ? prev : found));
        setTruncated(cut);
        setError(null);
      } catch (e) {
        if (!current) return;
        setFiles(null);
        setError(String(e));
      }
      setBusy(false);
      schedule(refreshDelay(performance.now() - started));
    };
    // Agents keep changing files, so visible results are searched again now and then.
    const schedule = (ms: number) => { timer = window.setTimeout(() => { if (visibleRef.current) search(false); else schedule(ms); }, ms); };

    setBusy(true);
    timer = window.setTimeout(() => { setCollapsed(new Set()); setPages(1); search(true); }, DEBOUNCE_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [text, options, include, exclude, includeIgnored, root, searchId, cancel]);

  const toggle = useCallback((path: string) => setCollapsed(prev => { const next = new Set(prev); if (!next.delete(path)) next.add(path); return next; }), []);
  const option = (key: keyof typeof options, label: string, icon: React.ReactNode) => (
    <button className={`text-search-option ${options[key] ? "active" : ""}`} aria-pressed={options[key]} title={label} aria-label={label} onClick={() => setOptions(o => ({ ...o, [key]: !o[key] }))}>{icon}</button>
  );
  const count = useMemo(() => countMatches(files ?? []), [files]);
  const filtering = !!(include.trim() || exclude.trim());

  return (
    <>
      <div className="text-search-form">
        <div className="text-search-field">
          <Search size={12} className="file-search-icon" />
          <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} placeholder="Search text" aria-label="Search text" spellCheck={false} />
          {busy && <span className="file-search-spinner" />}
          {text && <button className="file-search-clear" onClick={() => { setText(""); inputRef.current?.focus(); }} aria-label="Clear"><X size={12} /></button>}
          {option("match_case", "Match case", <CaseSensitive size={14} />)}
          {option("whole_word", "Match whole word", <WholeWord size={14} />)}
          {option("regex", "Use regular expression", <Regex size={13} />)}
        </div>
        <button className={`text-search-option text-search-more ${filtering ? "active" : ""}`} aria-expanded={showFilters} title="Files to include and exclude" aria-label="Files to include and exclude" onClick={() => setShowFilters(v => !v)}><Ellipsis size={14} /></button>
        {showFilters && (
          <>
            <label className="text-search-label">Files to include
              <span className="text-search-field"><input value={include} onChange={e => setInclude(e.target.value)} placeholder="e.g. *.ts, src" spellCheck={false} /></span>
            </label>
            <label className="text-search-label">Files to exclude
              <span className="text-search-field">
                <input value={exclude} onChange={e => setExclude(e.target.value)} placeholder="e.g. *.md, docs" spellCheck={false} />
                <button type="button" className={`text-search-option ${includeIgnored ? "" : "active"}`} aria-pressed={!includeIgnored} title="Skip node_modules and files in .gitignore" aria-label="Skip node_modules and files in .gitignore" onClick={e => { e.preventDefault(); onIncludeIgnoredChange(!includeIgnored); }}><FolderX size={13} /></button>
              </span>
            </label>
          </>
        )}
      </div>
      <div className="file-tree-scroll">
        {error && <div className="text-search-error">{error}</div>}
        {files && (count > 0 || !busy) && (
          <div className="text-search-summary">
            {count === 0 ? (filtering ? "No matches in the files you included" : "No matches")
              : truncated && !busy ? `Showing the first ${count.toLocaleString()} matches. Narrow the search to see the rest.`
              : `${count.toLocaleString()} ${count === 1 ? "match" : "matches"} in ${files.length.toLocaleString()} ${files.length === 1 ? "file" : "files"}`}
          </div>
        )}
        {files?.slice(0, shownGroups).map(f => <FileGroup key={f.path} file={f} open={!collapsed.has(f.path)} onToggle={toggle} onOpen={onOpen} />)}
        {hasMore && <div ref={endRef} />}
      </div>
    </>
  );
}
