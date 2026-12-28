import type { TabStatus } from "./tabStatus";

// The tabs that need the user, or finished while nobody looked.
export const waitingCount = (status: Record<string, TabStatus>) => Object.values(status).filter(s => s === "waiting" || s === "done").length;

export const badgeText = (count: number) => count <= 0 ? "" : count > 9 ? "9+" : String(count);
