import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, Download, ExternalLink, Loader2 } from "lucide-react";
import type { Installer } from "../hooks/useInstaller";
import type { UpdateInfo } from "../hooks/useUpdateCheck";

// What an update does, for Settings → About and the notice at the start. `working`: agents it would stop.
export const updateText = (info: UpdateInfo, working: string[]) => !info.program ? "Download the new version and install it over this one."
  : `xshell downloads it, checks it and starts again. Your tabs come back, but what runs in them is stopped.${working.length ? ` Working now: ${working.join(", ")}.` : ""}`;

export function UpdateButtons({ info, installer, className = "" }: { info: UpdateInfo; installer: Installer; className?: string }) {
  const { state, progress } = installer, spin = <Loader2 size={11} className="settings-spin" />;
  return (
    <>
      {info.program && <button className={`btn btn-primary ${className}`} onClick={installer.run} disabled={state === "downloading" || state === "restarting"}>
        {state === "downloading" ? <>{spin} Downloading{progress !== null ? ` ${Math.round(progress * 100)}%` : "…"}</>
          : state === "restarting" ? <>{spin} Restarting…</> : state === "installed" ? "Restart now" : <><Download size={11} /> Install and restart</>}
      </button>}
      {info.releaseUrl && <button className={`btn btn-ghost ${className}`} onClick={() => { invoke("open_url", { url: info.releaseUrl! }).catch(() => {}); }}>
        <ExternalLink size={11} /> {info.program ? "View release" : "Open download page"}
      </button>}
    </>
  );
}

export function UpdateProgress({ installer }: { installer: Installer }) {
  return (
    <>
      {installer.state === "downloading" && installer.progress !== null && <div className="upd-progress"><div className="upd-progress-bar" style={{ width: `${Math.round(installer.progress * 100)}%` }} /></div>}
      {installer.error && <div className="settings-install-error" role="alert"><AlertTriangle size={12} /><span>{installer.error}</span></div>}
    </>
  );
}
