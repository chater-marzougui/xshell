import type { Terminal } from "@xterm/xterm";

// The words agents' own session files use for the same states (see lib/tabStatus.ts).
export type LiveState = "busy" | "waiting" | "idle";

const LIVE_STATE = new Map<string, LiveState>([["idle", "idle"], ["working", "busy"], ["done", "idle"], ["blocked", "waiting"], ["error", "idle"]]);
const ID = /^[A-Za-z0-9_.+-]{1,32}(\/[A-Za-z0-9_.+-]{1,32}){0,7}$/;
const MAX_RECORDS = 256;

// Program Status Protocol (OSC 7501): programs report what they are doing. Codex always does;
// Claude Code and opencode 2 do once the terminal answers that it is supported.
// https://www.superlogical.com/rex/docs/build/program-status
export function trackProgramStatus(term: Terminal, onChange: (state: LiveState | undefined) => void): void {
  const records = new Map<string, LiveState>(); // by id; "" is the program itself
  let last: LiveState | undefined;
  const changed = () => {
    const states = [...records.values()];
    const now = (["waiting", "busy", "idle"] as const).find(s => states.includes(s));
    if (now !== last) { last = now; onChange(now); }
  };
  const dropUnfinished = () => {
    for (const [id, state] of records) if (state !== "idle") records.delete(id);
    changed();
  };

  term.parser.registerOscHandler(7501, data => {
    if (data.trim().startsWith("?")) { term.input("\x1b]7501;?\x1b\\", false); return true; }
    const report = Object.fromEntries(data.split(":").map(pair => pair.split("=", 2).map(s => s.trim())));
    const id: string = report.id ?? "";
    if (id && !ID.test(id)) return true;
    if (report.state === "clear") {
      for (const key of records.keys()) if (!id || key === id || key.startsWith(`${id}/`)) records.delete(key);
    } else {
      const state = LIVE_STATE.get(report.state);
      if (!state || (!records.has(id) && records.size >= MAX_RECORDS)) return true;
      records.set(id, state);
    }
    changed();
    return true;
  });
  // A shell prompt means the program is gone, even if it never said so.
  term.parser.registerOscHandler(133, data => { if (data.startsWith("A")) dropUnfinished(); return false; });
  term.parser.registerEscHandler({ final: "c" }, () => { records.clear(); changed(); return false; });
}
