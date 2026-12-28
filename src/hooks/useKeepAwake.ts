import { useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

// Work often starts again shortly after it ends.
const KEEP_AFTER_MS = 60_000;

// Keeps Windows from sleeping while agents work and for a minute after.
export function useKeepAwake(busy: boolean, enabled: boolean) {
  const on = useRef(false);
  const send = useCallback((value: boolean) => {
    on.current = value;
    invoke("keep_awake", { on: value }).catch(() => {});
  }, []);

  // A reloaded page must not leave the request on.
  useEffect(() => send(false), [send]);

  useEffect(() => {
    if (enabled && busy) { if (!on.current) send(true); return; }
    if (!on.current) return;
    if (!enabled) { send(false); return; }
    const timer = setTimeout(() => send(false), KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy, enabled, send]);
}
