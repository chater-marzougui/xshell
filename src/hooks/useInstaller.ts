import { useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { baseName } from "../lib/closing";
import { unsaved } from "../lib/drafts";
import type { Program } from "./useUpdateCheck";

// Downloads the program of a new version, puts it in the place of this one (src-tauri/src/update.rs)
// and restarts. "installed": the new one starts the next time, a restart now would lose something.
export type InstallState = "idle" | "downloading" | "installed" | "restarting";

export interface Installer {
  state: InstallState;
  progress: number | null; // 0..1
  error: string | null;
  run: () => Promise<void>;
}

export function useInstaller(program: Program | null): Installer {
  const [state, setState] = useState<InstallState>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!program) return;
    // The restart would lose them.
    const checkUnsaved = () => {
      const files = unsaved().map(u => baseName(u.path));
      if (files.length) throw new Error(`Save or discard your changes first: ${files.join(", ")}`);
    };
    let installed = state === "installed";
    setError(null);
    try {
      checkUnsaved();
      if (!installed) {
        setProgress(null);
        setState("downloading");
        const onProgress = new Channel<number>();
        onProgress.onmessage = setProgress;
        await invoke("install_update", { ...program, onProgress });
        installed = true;
        checkUnsaved();
      }
      setState("restarting");
      await invoke("restart_updated");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState(installed ? "installed" : "idle");
      setProgress(null);
    }
  }

  return { state, progress, error, run };
}
