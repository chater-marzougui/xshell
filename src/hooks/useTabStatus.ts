import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Tab } from "../types";
import type { LiveState } from "../lib/programStatus";
import { followLiveSessions, newAlerts, updateStatuses, type LiveAgent, type TabStatus } from "../lib/tabStatus";

const POLL_MS = 1500;

interface Options {
  tabs: Tab[];
  setTabs: (update: (prev: Tab[]) => Tab[]) => void;
  visibleTabIds: string[];
  // A tab the user is not looking at finished or needs them.
  onAlert: (tabId: string, status: TabStatus) => void;
  // The user is looking at the tab an alert was about.
  onSeen: (tabId: string) => void;
}

// Keeps each tab's status dot current and its session link pointing at the live session.
export function useTabStatus({ tabs, setTabs, visibleTabIds, onAlert, onSeen }: Options) {
  const [tabStatus, setTabStatus] = useState<Record<string, TabStatus>>({});
  const [reporting, setReporting] = useState<Set<string>>(() => new Set()); // tabs whose agent tells its state
  const statusRef = useRef(tabStatus);
  // Two sources: files agents keep about their sessions, and reports sent to the terminal.
  const liveRef = useRef<Record<string, LiveAgent>>({});
  const reportedRef = useRef<Record<string, LiveState | undefined>>({});
  const liveStatus = (id: string) => liveRef.current[id]?.status ?? reportedRef.current[id] ?? null;
  const latest = useRef({ tabs, visibleTabIds, onAlert, onSeen });
  latest.current = { tabs, visibleTabIds, onAlert, onSeen };
  const alerted = useRef(new Set<string>());

  const apply = useCallback((marked: Record<string, TabStatus>) => {
    const { tabs, visibleTabIds, onAlert, onSeen } = latest.current;
    const isVisible = (id: string) => document.hasFocus() && visibleTabIds.includes(id);
    const ids = tabs.map(t => t.id);
    const live = Object.fromEntries(ids.flatMap(id => { const status = liveStatus(id); return status ? [[id, { status }]] : []; }));
    const next = updateStatuses(marked, ids, live, isVisible);
    for (const id of newAlerts(statusRef.current, next)) if (!isVisible(id)) { alerted.current.add(id); onAlert(id, next[id]); }
    for (const id of alerted.current) if (isVisible(id)) { alerted.current.delete(id); onSeen(id); }
    statusRef.current = next;
    setTabStatus(next);
    const telling = ids.filter(id => live[id]);
    setReporting(prev => prev.size === telling.length && telling.every(id => prev.has(id)) ? prev : new Set(telling));
  }, []);

  const reportStatus = useCallback((tabId: string, state: LiveState | undefined) => {
    reportedRef.current[tabId] = state;
    apply(statusRef.current);
  }, [apply]);

  // For agents that report live state the bell adds nothing.
  const markAttention = useCallback((tabId: string) => {
    if (!liveStatus(tabId)) apply({ ...statusRef.current, [tabId]: "waiting" });
  }, [apply]);

  const hasTabs = tabs.length > 0;
  useEffect(() => {
    if (!hasTabs) return;
    let running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        liveRef.current = await invoke<Record<string, LiveAgent>>("get_live_agents");
        setTabs(prev => followLiveSessions(prev, liveRef.current));
        apply(statusRef.current);
      } catch (_) {}
      running = false;
    };
    poll();
    const interval = setInterval(poll, POLL_MS);
    return () => clearInterval(interval);
  }, [hasTabs, setTabs, apply]);

  // Looking at a tab clears its mark right away.
  const visibleKey = visibleTabIds.join("|");
  useEffect(() => {
    const refresh = () => apply(statusRef.current);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [visibleKey, apply]);

  return { tabStatus, reporting, markAttention, reportStatus };
}
