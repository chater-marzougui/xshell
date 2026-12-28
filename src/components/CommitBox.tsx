import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown, ArrowUp, Check, Sparkles } from "lucide-react";
import { AGENTS, type AgentId } from "../agents";
import type { GitStatus } from "../types";
import { PULLED_EVENT } from "../lib/gitNews";

const WRITERS: AgentId[] = ["claude", "codex", "opencode"];

interface Props {
  cwd: string;
  agent: AgentId;
  status: GitStatus;
  stagedCount: number;
  // Kept by the caller: the panel can be closed halfway through a message.
  message: string;
  onMessage: (message: string) => void;
  onDone: () => void;
}

type Busy = "commit" | "push" | "pull" | "write";

export function CommitBox({ cwd, agent, status, stagedCount, message, onMessage, onDone }: Props) {
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = new Set(status.files.map(f => f.path)).size;
  const all = stagedCount === 0; // nothing kept yet: commit every change
  const canPush = status.ahead > 0 || !status.has_upstream;
  const canPull = status.behind > 0;

  const run = async (what: Busy, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError(String(e)); }
    setBusy(null);
    onDone();
  };
  const commit = () => run("commit", async () => { await invoke("git_commit", { cwd, message, all }); onMessage(""); });
  const push = () => run("push", () => invoke("git_push", { cwd }));
  const pull = () => run("pull", async () => { await invoke("git_pull", { cwd }); window.dispatchEvent(new CustomEvent(PULLED_EVENT, { detail: cwd })); });
  const write = () => run("write", async () => onMessage(await invoke<string>("write_commit_message", { cwd, agent, all })));

  if (total === 0 && !canPush && !canPull && !error) return null;
  return (
    <div className="commit-box">
      {total > 0 && (
        <div className="commit-message">
          <textarea value={message} placeholder="Commit message" aria-label="Commit message" spellCheck rows={Math.min(8, Math.max(2, message.split("\n").length))}
            readOnly={busy === "write"} onChange={e => onMessage(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && message.trim()) { e.preventDefault(); commit(); } }} />
          {WRITERS.includes(agent) && (
            <button className="commit-write" disabled={!!busy} onClick={write} title={`Let ${AGENTS[agent].label} write the message`} aria-label="Write the message">
              {busy === "write" ? <span className="file-search-spinner" /> : <Sparkles size={13} />}
            </button>
          )}
        </div>
      )}
      <div className="commit-actions">
        {total > 0 && (
          <button className="btn btn-primary" disabled={!!busy || !message.trim()} onClick={commit} title={all ? "Commit every change below (Ctrl+Enter)" : "Commit the staged changes (Ctrl+Enter)"}>
            <Check size={12} />{busy === "commit" ? "Committing…" : all ? `Commit all ${total} file${total === 1 ? "" : "s"}` : `Commit ${stagedCount} staged`}
          </button>
        )}
        {canPull && (
          <button className="btn" disabled={!!busy} onClick={pull} title={`Get ${status.behind} new commit${status.behind === 1 ? "" : "s"} from the remote branch`}>
            <ArrowDown size={12} />{busy === "pull" ? "Pulling…" : `Pull ${status.behind}`}
          </button>
        )}
        {canPush && (
          <button className="btn" disabled={!!busy} onClick={push} title={status.has_upstream ? `Push to the remote branch` : `Create "${status.branch}" on the remote and push`}>
            <ArrowUp size={12} />{busy === "push" ? "Pushing…" : status.has_upstream ? `Push ${status.ahead}` : "Publish branch"}
          </button>
        )}
      </div>
      {error && <pre className="commit-error selectable" role="alert">{error}</pre>}
    </div>
  );
}
