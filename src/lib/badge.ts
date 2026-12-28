import type { TabStatus } from "./tabStatus";

// The tabs that need the user, or finished while nobody looked. By tab: a closed one keeps its
// status until the next poll.
export const waitingCount = (status: Record<string, TabStatus>, tabIds: string[]) => tabIds.filter(id => status[id] === "waiting" || status[id] === "done").length;

export const badgeText = (count: number) => count <= 0 ? "" : count > 9 ? "9+" : String(count);
