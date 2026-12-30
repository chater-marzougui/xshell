// A team is a bundle of tabs (lib/bundles.ts) whose agents work together on several projects.
import { AGENTS, type AgentId } from "../agents";
import type { SessionInfo, Tab } from "../types";
import { tabName } from "./tabNames";
import type { TabStatus } from "./tabStatus";

export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function cantJoin(path: string): string | null {
  const name = folderName(path);
  if (/(^|[-_.])secrets?$/i.test(name)) return "Secrets, can't be added";
  return /^data$/i.test(name) ? "Data, can't be added" : null;
}

// Agents that can lead: they run commands in their own tab, so xshell knows who asks. Codex runs
// them in a service all its tabs share.
export const canLead = (agent: AgentId | undefined) => (agent ?? "claude") === "claude" || agent === "opencode";

export interface Choice { value: string; label: string } // "open:<tab>", "past:<chat>" or "new:<agent>"
export interface Choices { open: Choice[]; past: Choice[]; fresh: Choice[] }
const PAST = 15;

// The chats of a project that can join a team.
export function choices(path: string, tabs: Tab[], sessions: SessionInfo[], agents: AgentId[]): Choices {
  const here = tabs.filter(t => t.shellMode !== "raw" && t.type === "terminal" && t.projectPath?.toLowerCase() === path.toLowerCase());
  const open = new Set(here.map(t => t.sessionId));
  return {
    open: here.sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0)).map(t => ({ value: `open:${t.id}`, label: tabName(t) })),
    past: sessions.filter(s => !open.has(s.id)).sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, PAST).map(s => ({ value: `past:${s.id}`, label: s.title })),
    fresh: agents.map(a => ({ value: `new:${a}`, label: `New chat with ${AGENTS[a].label}` })),
  };
}

export const firstChoice = ({ open, fresh }: Choices, preferred: AgentId | "ask") =>
  (open[0] ?? fresh.find(f => f.value === `new:${preferred}`) ?? fresh[0])?.value ?? "new:claude";

export type MemberState = "starting" | "ready" | TabStatus;
export const STATE_LABEL: Record<MemberState, string> = { starting: "Not ready", ready: "Ready", working: "Working", waiting: "Needs you", done: "Finished" };

// `reports`: the agent has told its state. Cursor and Antigravity never do.
export function memberState(tab: Tab, status: TabStatus | undefined, reports: boolean): MemberState {
  return status ?? (reports || tab.agent === "cursor" || tab.agent === "antigravity" ? "ready" : "starting");
}
