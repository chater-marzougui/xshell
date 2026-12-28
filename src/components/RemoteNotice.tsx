import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown } from "lucide-react";
import { describeNews, PULLED_EVENT, type RepoNews } from "../lib/gitNews";

const SHOWN = 3;

// Offers to pull commits that are on the remote but not here yet.
export function RemoteNotice({ news, onLater }: { news: RepoNews; onLater: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const diverged = news.ahead > 0;
  const pull = async () => {
    setBusy(true);
    setError("");
    try {
      await invoke("git_pull", { cwd: news.repo });
      window.dispatchEvent(new CustomEvent(PULLED_EVENT, { detail: news.repo }));
    } catch (e) { setError(String(e)); setBusy(false); }
  };
  return (
    <div className="notice-card" role="status">
      <div className="leftover-title">{describeNews(news)}</div>
      <div className="leftover-where" title={news.repo}>{news.label}</div>
      <ul className="notice-commits">
        {news.subjects.slice(0, SHOWN).map((s, i) => <li key={i} className="truncate" title={s}>{s}</li>)}
        {news.behind > SHOWN && <li>and {news.behind - SHOWN} more</li>}
      </ul>
      {diverged && <div className="notice-text">You also have {news.ahead} of your own, so they must be merged or rebased. Your agent can do that.</div>}
      {error && <div className="leftover-error">{error}</div>}
      <div className="notice-actions">
        <button className="btn" disabled={busy} onClick={onLater}>{diverged ? "OK" : "Later"}</button>
        {!diverged && <button className="btn btn-primary" disabled={busy} onClick={pull}><ArrowDown size={12} />{busy ? "Pulling…" : "Pull"}</button>}
      </div>
    </div>
  );
}
