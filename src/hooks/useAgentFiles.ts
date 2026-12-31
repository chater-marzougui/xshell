import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { showFile } from "../lib/openFiles";
import { tabToShowIn, type ShownFile } from "../lib/shownFile";
import type { Tab } from "../types";

interface Options { ready: boolean; on: boolean; tabs: Tab[]; active: string | null }

// Opens the files that agents show with `xshell-show`. `on` is whether agents are told of it.
export function useAgentFiles(options: Options): void {
  const { ready, on } = options;
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => { if (ready) invoke("set_show_skill", { on })?.catch(() => {}); }, [ready, on]);
  useEffect(() => {
    const listening = listen<ShownFile>("show-file", ({ payload }) => {
      const tab = tabToShowIn(latest.current.tabs, latest.current.active, payload);
      if (tab) showFile(tab, payload.path);
      else invoke("open_in_browser", { path: payload.path })?.catch(() => {});
    });
    return () => { listening?.then(stop => stop()).catch(() => {}); };
  }, []);
}
