import { useCallback, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

const REPO = "chater-marzougui/xshell";

// The program of a release, and its checksum.
export interface Program { url: string; sha256: string }

export interface ReleaseEntry {
  version: string;
  url: string;
  notes: string;
  publishedAt: string | null;
  program: Program | null;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  releases: ReleaseEntry[];
  program: Program | null; // of the latest version, when this one can be replaced by it
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

const parts = (version: string) => version.split(".").map(n => parseInt(n, 10) || 0);
function compare(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

interface Asset { name: string; browser_download_url: string; digest?: string | null }
function programOf(assets: Asset[] = []): Program | null {
  const found = assets.find(a => /_x64\.exe$/.test(a.name)), sha256 = found?.digest?.match(/^sha256:(.+)$/)?.[1];
  return found && sha256 ? { url: found.browser_download_url, sha256 } : null;
}

// The releases on GitHub say what the latest version is, and are the changelog in Settings → About.
// `program` can be installed from here: only on Windows, and where xshell may write to its folder.
export function useUpdateCheck(): UpdateInfo {
  const [currentVersion, setCurrentVersion] = useState("");
  const [canUpdate, setCanUpdate] = useState(false);
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [version, can] = await Promise.all([getVersion(), invoke<boolean>("can_update").catch(() => false)]);
        if (cancelled) return;
        setCurrentVersion(version);
        setCanUpdate(can);
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: "application/vnd.github+json" } });
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const data = await res.json() as Array<{ tag_name?: string; html_url?: string; body?: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets?: Asset[] }>;
        if (cancelled) return;
        setReleases(data
          .filter(r => !r.draft && !r.prerelease && r.tag_name)
          .map(r => ({ version: r.tag_name!.replace(/^v/i, ""), url: r.html_url || "", notes: r.body || "", publishedAt: r.published_at || null, program: programOf(r.assets) }))
          .sort((a, b) => compare(b.version, a.version)));
      } catch (e: any) {
        if (!cancelled) setError(e?.message || String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tick]);

  const refresh = useCallback(() => setTick(t => t + 1), []);
  const latest = releases[0];
  return {
    currentVersion,
    latestVersion: latest?.version ?? null,
    updateAvailable: !!latest && !!currentVersion && compare(latest.version, currentVersion) > 0,
    releaseUrl: latest?.url || null,
    releaseNotes: latest?.notes || null,
    publishedAt: latest?.publishedAt ?? null,
    program: canUpdate ? latest?.program ?? null : null,
    releases, loading, error, refresh,
  };
}
