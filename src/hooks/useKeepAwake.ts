import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

// Work often starts again shortly after it ends.
const KEEP_AFTER_MS = 60_000;
const RETRY_MS = 60_000;

// Keeps Windows from sleeping while agents work and for a minute after.
export function useKeepAwake(busy: boolean, enabled: boolean) {
  const on = useRef(false);
  const failedAt = useRef(0);
  const logged = useRef(false);
  const [failures, setFailures] = useState(0);
  const send = useCallback((value: boolean) => {
    on.current = value;
    failedAt.current = 0;
    invoke("keep_awake", { on: value }).catch(e => {
      // A request that did not end leaves nothing to make again.
      if (!value) return;
      on.current = false;
      failedAt.current = Date.now();
      if (!logged.current) { logged.current = true; console.error("keep awake", e); }
      setFailures(n => n + 1);
    });
  }, []);

  // A reloaded page must not leave the request on.
  useEffect(() => send(false), [send]);

  useEffect(() => {
    if (enabled && busy) {
      if (on.current) return;
      const wait = failedAt.current + RETRY_MS - Date.now();
      if (wait <= 0) { send(true); return; }
      const retry = setTimeout(() => send(true), wait);
      return () => clearTimeout(retry);
    }
    if (!on.current) return;
    if (!enabled) { send(false); return; }
    const timer = setTimeout(() => send(false), KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy, enabled, failures, send]);
}
