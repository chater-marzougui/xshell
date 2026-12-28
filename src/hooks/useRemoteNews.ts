import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { PULLED_EVENT, type GitRepo, type RemoteNews, type RepoNews } from "../lib/gitNews";

const CHECK_MS = 15 * 60_000;
const MAX_REPOS = 10;
const DECLINED = "git-news-declined";

const readDeclined = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(DECLINED) ?? "{}"); } catch { return {}; } };

// Looks for new commits on the remotes of the open projects: when one is opened and now and then.
export function useRemoteNews(projects: string[], enabled: boolean) {
  const [news, setNews] = useState<RepoNews[]>([]);
  const [declined, setDeclined] = useState(readDeclined);
  const checked = useRef(new Map<string, number>());

  const key = [...new Set(projects)].sort().join("\n");
  useEffect(() => {
    if (!enabled) { setNews([]); checked.current.clear(); return; }
    let stopped = false, running = false;
    const open = key.split("\n").filter(Boolean);
    setNews(prev => prev.filter(n => open.includes(n.project)));
    const run = async () => {
      if (running) return;
      running = true;
      // One after the other: this is no reason to keep the connection busy.
      for (const project of open) {
        if (stopped) break;
        if (Date.now() - (checked.current.get(project) ?? 0) < CHECK_MS) continue;
        checked.current.set(project, Date.now());
        const repos = await invoke<GitRepo[]>("list_git_repos", { root: project }).catch(() => []);
        for (const r of repos.slice(0, MAX_REPOS)) {
          const found = await invoke<RemoteNews | null>("git_check_remote", { cwd: r.path }).catch(() => null);
          setNews(prev => [...prev.filter(n => n.repo !== r.path), ...(found ? [{ ...found, repo: r.path, project, label: r.name || project.split(/[\\/]/).filter(Boolean).pop() || project }] : [])]);
        }
      }
      running = false;
    };
    run();
    const timer = setInterval(run, 60_000);
    return () => { stopped = true; clearInterval(timer); };
  }, [key, enabled]);

  useEffect(() => {
    const pulled = (e: Event) => setNews(prev => prev.filter(n => n.repo !== (e as CustomEvent<string>).detail));
    window.addEventListener(PULLED_EVENT, pulled);
    return () => window.removeEventListener(PULLED_EVENT, pulled);
  }, []);

  const decline = useCallback((n: RepoNews) => setDeclined(prev => {
    const next = { ...prev, [n.repo]: n.commit };
    localStorage.setItem(DECLINED, JSON.stringify(next));
    return next;
  }), []);
  return { news, declined, decline };
}
