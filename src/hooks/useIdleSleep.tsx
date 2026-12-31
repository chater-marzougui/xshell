import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { unsaved } from "../lib/drafts";
import { dueToSleep, isQuiet, type SleepSettings } from "../lib/idleSleep";
import { hasUnsent, isOpen } from "../lib/prompting";
import { tabName } from "../lib/tabNames";
import type { Tab } from "../types";

const LOOK_MS = 30_000;
const AGAIN_MS = 5 * 60_000; // after something still ran

interface Options {
  settings: SleepSettings;
  tabs: Tab[];
  visible: string[];
  status: Record<string, string>;
  reporting: Set<string>; // tabs whose agent has told its state
  busy: string[];
  sleep: (tabId: string) => void;
}

// Ends the agents of idle tabs for now. What would be lost with one is looked up first (src-tauri/src/sleep.rs).
export function useIdleSleep(options: Options): { sleepNow: (tabId: string) => void; question: ReactNode } {
  const latest = useRef(options);
  latest.current = options;
  const quietSince = useRef(new Map<string, number>());
  const refused = useRef(new Map<string, number>());
  const [asked, ask] = useState<{ tab: Tab; why: string[] } | null>(null);

  const quiet = useCallback((tab: Tab) => {
    const { visible, status, reporting, busy } = latest.current;
    return isQuiet(tab, { visible, status, reporting, busy, running: isOpen, unsent: hasUnsent, unsaved: id => unsaved(id).length > 0 });
  }, []);
  const look = useCallback(() => {
    const now = new Set(latest.current.tabs.filter(quiet).map(t => t.id));
    for (const id of quietSince.current.keys()) if (!now.has(id)) { quietSince.current.delete(id); refused.current.delete(id); }
    for (const id of now) if (!quietSince.current.has(id)) quietSince.current.set(id, Date.now());
  }, [quiet]);
  // Between two looks of the timer an agent can work and end.
  const { status, visible, busy, reporting } = options;
  useEffect(look, [look, status, visible, busy, reporting]);

  const whyAwake = useCallback((tab: Tab, quietSeconds: number) =>
    invoke<string[]>("why_awake", { id: tab.id, agent: tab.agent || "claude", sessionId: tab.sessionId, projectPath: tab.projectPath, quietSeconds }), []);

  const { on } = options.settings;
  useEffect(() => {
    if (!on) return;
    let checking = false;
    const timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        look();
        const { tabs, settings } = latest.current;
        for (const tab of dueToSleep(tabs, quietSince.current, settings, Date.now())) {
          if (Date.now() - (refused.current.get(tab.id) ?? -Infinity) < AGAIN_MS) continue;
          const why = await whyAwake(tab, settings.minutes * 60);
          const still = latest.current.tabs.find(t => t.id === tab.id);
          if (!still || !quiet(still)) continue;
          if (why.length) refused.current.set(tab.id, Date.now());
          else { quietSince.current.delete(tab.id); latest.current.sleep(tab.id); }
        }
      } catch { /* the next one may do */ } finally { checking = false; }
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [on, look, quiet, whyAwake]);

  const sleepNow = useCallback(async (id: string) => {
    const tab = latest.current.tabs.find(t => t.id === id);
    if (!tab) return;
    const { status } = latest.current;
    const why = [
      ...(status[id] === "working" ? ["Its agent is working."] : status[id] === "waiting" ? ["Its agent asks you something."] : []),
      ...(hasUnsent(id) ? ["You have unsent text there."] : []),
      ...await whyAwake(tab, 0).catch(e => [String(e)]),
    ];
    if (why.length) ask({ tab, why }); else latest.current.sleep(id);
  }, [whyAwake]);

  const question = asked && createPortal(
    <ConfirmDialog title={`Put "${tabName(asked.tab)}" to sleep?`} lines={[...asked.why, "Sleeping ends that. The chat itself is kept."]} confirm="Sleep anyway" danger
      onConfirm={() => { ask(null); latest.current.sleep(asked.tab.id); }} onCancel={() => ask(null)} />, document.body);
  return { sleepNow, question };
}
