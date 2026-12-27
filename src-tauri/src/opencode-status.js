// Loaded into opencode 1 by xshell (see opencode_status_env in lib.rs). Writes what opencode is
// doing to a small file, in the form Claude Code uses for its own sessions.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.XSHELL_LIVE_DIR;
const file = dir && join(dir, `${process.pid}.json`);
const busy = new Set(); // sessions, subagents included
const asking = new Set(); // open permission requests and questions
let written = "";

function save(sessionId, cwd) {
  const status = asking.size ? "waiting" : busy.size ? "busy" : "idle";
  if (status === written) return;
  written = status;
  try { writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId, cwd, status })); } catch {}
}

if (file) process.on("exit", () => { try { rmSync(file, { force: true }); } catch {} });

export const XshellStatus = async ({ directory }) => ({
  event: async ({ event }) => {
    if (!file) return;
    const p = event.properties ?? {};
    switch (event.type) {
      case "session.status":
        if (p.status?.type === "idle") busy.delete(p.sessionID); else busy.add(p.sessionID);
        break;
      case "session.deleted": busy.delete(p.sessionID ?? p.info?.id); break;
      case "permission.asked": case "question.asked": asking.add(p.id); break;
      case "permission.replied": case "question.replied": case "question.rejected": asking.delete(p.requestID); break;
      default: return;
    }
    save(p.sessionID ?? "", directory);
  },
});
