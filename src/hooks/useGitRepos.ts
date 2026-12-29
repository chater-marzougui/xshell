import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { pickRepo, type GitRepo } from "../lib/gitNews";
import type { GitStatus } from "../types";
import { pollWhileShown } from "../lib/shown";

const COUNT_MS = 10_000;
const storageKey = (project: string) => `git-repo:${project.toLowerCase()}`;

const countChanges = async (repos: GitRepo[]) => Object.fromEntries(await Promise.all(repos.map(async r => {
  const status = await invoke<GitStatus>("get_git_status", { cwd: r.path }).catch(() => null);
  return [r.path, new Set(status?.files.map(f => f.path)).size] as const;
})));

// The repositories in a project folder and the one shown in the git panel. `poll`: keep the
// number of changes in each of them current.
export function useGitRepos(project: string | undefined, enabled: boolean, poll: boolean) {
  const [repos, setRepos] = useState<GitRepo[]>([]);
  const [changes, setChanges] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<string | null>(null);

  // Looked up again whenever polling starts: one may have been cloned since.
  useEffect(() => {
    if (!project || !enabled) return;
    let stale = false;
    (async () => {
      const found = await invoke<GitRepo[]>("list_git_repos", { root: project });
      const counts = found.length > 1 ? await countChanges(found) : {};
      if (stale) return;
      setRepos(found);
      setChanges(counts);
      setPicked(now => pickRepo(found, counts, now ?? localStorage.getItem(storageKey(project)))?.path ?? null);
    })().catch(() => {});
    return () => { stale = true; };
  }, [project, enabled, poll]);

  const several = repos.length > 1;
  useEffect(() => {
    if (!poll || !several) return;
    let stale = false;
    const stop = pollWhileShown(() => { countChanges(repos).then(c => { if (!stale) setChanges(c); }); }, COUNT_MS);
    return () => { stale = true; stop(); };
  }, [poll, several, repos]);

  const pick = useCallback((path: string) => {
    setPicked(path);
    if (project) localStorage.setItem(storageKey(project), path);
  }, [project]);
  return { repos, changes, repo: repos.find(r => r.path === picked), pick };
}
