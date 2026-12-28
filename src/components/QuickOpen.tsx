import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search } from "lucide-react";
import { fileIconUrl } from "../lib/fileIcons";

export interface NameHit { path: string; name: string; rel: string; is_dir: boolean }

interface Props { root: string; includeIgnored: boolean; onOpen: (path: string) => void; onClose: () => void }

// Find a file by name and open it, keyboard first.
export function QuickOpen({ root, includeIgnored, onOpen, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NameHit[] | null>(null);
  const [selected, setSelected] = useState(0);
  const refresh = useRef(true);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    invoke<NameHit[]>("find_files", { root, query, filesOnly: true, includeIgnored, refresh: refresh.current, limit: 50 })
      .then(h => { refresh.current = false; if (current) { setHits(h); setSelected(0); } })
      .catch(() => { if (current) setHits([]); });
    return () => { current = false; };
  }, [query, root, includeIgnored]);

  useEffect(() => { listRef.current?.children[selected]?.scrollIntoView({ block: "nearest" }); }, [selected]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = hits?.length ?? 0;
      if (n) setSelected(s => (s + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "Enter" && hits?.[selected]) {
      e.preventDefault(); // else the terminal, which gets the focus back, receives it
      onOpen(hits[selected].path);
    }
  };

  return (
    <div className="quick-open-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="quick-open" role="dialog" aria-label="Find file">
        <div className="file-search-bar">
          <Search size={12} className="file-search-icon" />
          <input autoFocus className="file-search-input" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Find a file by name…" aria-label="File name" spellCheck={false} />
        </div>
        <div className="quick-open-list" ref={listRef}>
          {hits?.map((h, i) => (
            <div key={h.path} className={`file-row ${i === selected ? "file-row-active" : ""}`} onPointerMove={() => setSelected(i)} onClick={() => onOpen(h.path)}>
              <img className="file-icon" src={fileIconUrl(h.name)} alt="" draggable={false} />
              <span className="file-name">{h.name}</span>
              <span className="file-row-sub">{h.rel.slice(0, -h.name.length - 1)}</span>
            </div>
          ))}
        </div>
        {hits?.length === 0 && <div className="git-panel-empty">No files found</div>}
        {hits === null && <div className="git-panel-empty">Reading file list…</div>}
      </div>
    </div>
  );
}
