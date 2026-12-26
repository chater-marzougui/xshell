import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SessionInfo } from "../types";

export interface HistoryHit {
  session: SessionInfo;
  role: "user" | "assistant";
  snippet: string;
  ranges: [number, number][];
  count: number;
}

const DEBOUNCE_MS = 300;
const MIN_CHARS = 3;

// Sessions whose conversation contains the words of `query`. `busy` while results are pending.
export function useHistorySearch(query: string): { hits: HistoryHit[]; busy: boolean } {
  const [state, setState] = useState<{ query: string; hits: HistoryHit[] }>({ query: "", hits: [] });
  const wanted = query.trim().length >= MIN_CHARS ? query.trim() : "";
  useEffect(() => {
    let current = true;
    // An empty query cancels a search that is still running.
    const timer = window.setTimeout(() => {
      invoke<HistoryHit[]>("search_history", { query: wanted })
        .then(hits => { if (current) setState({ query: wanted, hits }); })
        .catch(() => { if (current) setState({ query: wanted, hits: [] }); });
    }, wanted ? DEBOUNCE_MS : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [wanted]);
  return { hits: wanted ? state.hits : [], busy: wanted !== state.query };
}
