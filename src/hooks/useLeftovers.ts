import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { afterClose, type Leftover, type LeftoverMode } from "../lib/leftovers";
import { pollWhileShown } from "../lib/shown";

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const REFRESH_MS = 15_000;

export function useLeftovers(tabIds: string[], ready: boolean, mode: LeftoverMode) {
  const [left, setLeft] = useState<Leftover[]>([]);
  const [asking, setAsking] = useState<string[]>([]);
  const [error, setError] = useState("");
  const open = useRef(tabIds);
  open.current = tabIds;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const list = useCallback(() => invoke<Leftover[]>("list_leftovers", { openTabs: open.current }), []);
  const stop = useCallback((tab: string) => invoke<void>("stop_leftovers", { tab }), []);
  const refresh = useCallback(async () => { try { setLeft(await list()); } catch (_) {} }, [list]);

  // Whatever way a tab was closed: it is no longer there.
  const known = useRef<string[]>([]);
  const ids = tabIds.join("\n");
  useEffect(() => {
    const closed = known.current.filter(id => !open.current.includes(id));
    known.current = open.current;
    if (!closed.length) return;
    afterClose(closed, modeRef.current, { list, stop, wait }).then(({ ask, left }) => {
      setLeft(left);
      setAsking(prev => [...new Set([...prev, ...ask])]);
    }).catch(() => {});
  }, [ids, list, stop]);

  // Ones from before xshell was restarted.
  useEffect(() => { if (ready) wait(5000).then(refresh); }, [ready, refresh]);
  const any = left.length > 0;
  useEffect(() => {
    if (!any) return;
    return pollWhileShown(refresh, REFRESH_MS);
  }, [any, refresh]);

  const keep = useCallback((tab: string) => setAsking(prev => prev.filter(t => t !== tab)), []);
  const end = useCallback(async (tab: string) => {
    setError("");
    try { await stop(tab); keep(tab); } catch (e) { setError(String(e)); }
    await refresh();
  }, [stop, keep, refresh]);

  return { left, asking: left.filter(l => asking.includes(l.tab)), error, refresh, keep, end };
}
