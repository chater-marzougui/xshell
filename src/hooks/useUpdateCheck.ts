import { useCallback, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";

const REPO = "chater-marzougui/xshell";

export interface ReleaseEntry {
  version: string;
  url: string;
  notes: string;
  publishedAt: string | null;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  releases: ReleaseEntry[];
  update: Update | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

const parts = (version: string) => version.split(".").map(n => parseInt(n, 10) || 0);
function compare(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

// The releases on GitHub say what the latest version is, and are the changelog in Settings → About.
// The updater plugin can also install one, but only in a build with signed updates of its own:
// `update` is null in all others, which then offer the download page.
export function useUpdateCheck(): UpdateInfo {
  const [currentVersion, setCurrentVersion] = useState("");
  const [update, setUpdate] = useState<Update | null>(null);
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
        const [version, installable] = await Promise.all([getVersion(), check().catch(() => null)]);
        if (cancelled) return;
        setCurrentVersion(version);
        setUpdate(installable);
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: "application/vnd.github+json" } });
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const data = await res.json() as Array<{ tag_name?: string; html_url?: string; body?: string; published_at?: string; draft?: boolean; prerelease?: boolean }>;
        if (cancelled) return;
        setReleases(data
          .filter(r => !r.draft && !r.prerelease && r.tag_name)
          .map(r => ({ version: r.tag_name!.replace(/^v/i, ""), url: r.html_url || "", notes: r.body || "", publishedAt: r.published_at || null }))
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
    releases, update, loading, error, refresh,
  };
}
