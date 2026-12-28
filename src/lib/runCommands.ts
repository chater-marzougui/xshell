import { invoke } from "@tauri-apps/api/core";
import { detectPlatform } from "../shells";
import type { ProjectCommand, ProjectSettings, Tab } from "../types";

export interface Suggested { name: string; command: string }

export function suggestions(scripts: Suggested[], saved: ProjectCommand[]): Suggested[] {
  return scripts.filter(s => !saved.some(c => c.command === s.command));
}

// What the form saves. Null without a command.
export function commandFrom(name: string, command: string, id: string): ProjectCommand | null {
  const line = command.replace(/[\r\n]+/g, "").trim();
  return line ? { id, name: name.trim() || line, command: line } : null;
}

// A project keeps an entry only while there is something in it.
export function putSettings(all: Record<string, ProjectSettings>, key: string, entry: ProjectSettings): Record<string, ProjectSettings> {
  const next = { ...all, [key]: entry };
  if (!entry.icon && !entry.color && !entry.customName && !entry.folders?.length && !entry.commands?.length && !entry.background && entry.colorStrength === undefined) delete next[key];
  return next;
}

// What the shell of each tab is up to; no entry for a tab that has not started one.
// "typing": a command was typed and has not been seen running yet.
export const shells = new Map<string, "starting" | "typing" | "up" | "ended">();

const busy = (id: string) => invoke<boolean>("terminal_is_busy", { id });

// A shell can take seconds to get to a command. One that needs no program is never busy, so give up.
async function watch(id: string) {
  for (let i = 0; i < 50 && shells.get(id) === "typing"; i++) {
    await new Promise(done => setTimeout(done, 200));
    if (await busy(id).catch(() => false)) break;
  }
  if (shells.get(id) === "typing") shells.set(id, "up");
}

// A tab left in "typing" would only ever be shown, so a failed call puts it back.
const orUp = <T>(id: string, call: Promise<T>) => call.catch(e => { shells.set(id, "up"); throw e; });

// Keys that empty the line at a prompt, so half-typed text is not joined to the command.
function clearLine(shellId?: string): string {
  if (shellId !== "powershell" && shellId !== "pwsh" && shellId !== "cmd") return "\x05\x15"; // Ctrl+E, Ctrl+U
  // Escape. On Windows a bare one in front of text is read as Alt+letter, so it goes as ConPTY's own key event.
  return detectPlatform() === "windows" ? "\x1b[27;1;27;1;0;1_" : "\x1b";
}

async function typeCommand(id: string, command: string, clear = "") {
  shells.set(id, "typing");
  await orUp(id, invoke("write_terminal", { id, data: `${clear}${command}\r` }));
  watch(id);
}

// Called once a tab's shell has been started.
export function typeWhenStarted(id: string, tab: Tab) {
  if (tab.runOnStart && tab.runCommand) typeCommand(id, tab.runCommand).catch(() => {});
  else shells.set(id, "up");
}

// Goes to the command's tab and runs it there again, or opens one.
export async function runProjectCommand(tabs: Tab[], projectPath: string, command: string,
  to: { show: (id: string) => void; start: (id: string) => void; create: () => void }) {
  const project = projectPath.toLowerCase();
  for (const { id, shellId } of tabs.filter(t => t.runCommand === command && t.projectPath?.toLowerCase() === project)) {
    const state = shells.get(id);
    if (state === "ended") continue;
    // Not started yet: it types the command itself when it is.
    if (!state || state === "starting") { to.start(id); to.show(id); return; }
    if (state === "typing") { to.show(id); return; }
    shells.set(id, "typing"); // a second click meanwhile must not type as well
    if (!await orUp(id, invoke<boolean>("terminal_is_open", { id }))) { shells.set(id, "ended"); continue; }
    to.show(id);
    if (await orUp(id, busy(id))) shells.set(id, "up");
    else await typeCommand(id, command, clearLine(shellId));
    return;
  }
  to.create();
}
