// Repositories of a project, and new commits on their remotes (see remote.rs).
export interface GitRepo { path: string; name: string }
export interface RemoteNews { branch: string; upstream: string; commit: string; ahead: number; behind: number; subjects: string[] }
export interface RepoNews extends RemoteNews { repo: string; project: string; label: string }

// Sent on the window after a pull, so that a notice about the same commits goes away.
export const PULLED_EVENT = "xshell-pulled";

export function pickRepo(repos: GitRepo[], changes: Record<string, number>, last: string | null): GitRepo | undefined {
  return repos.find(r => r.path === last) ?? repos.find(r => changes[r.path] > 0) ?? repos[0];
}

export const describeNews = (n: RemoteNews) => `${n.behind} new commit${n.behind === 1 ? "" : "s"} on ${n.upstream}`;

// `declined`: per repository, the remote commit the user chose to leave for later. `working`:
// projects where an agent is busy, whose files must not change under it.
export function visibleNews(news: RepoNews[], declined: Record<string, string>, working: string[]): RepoNews[] {
  const busy = new Set(working.map(p => p.toLowerCase()));
  return news.filter(n => declined[n.repo] !== n.commit && !busy.has(n.project.toLowerCase()));
}
