// Programs that a closed tab left running (see leftovers.rs).
export type LeftoverMode = "ask" | "stop" | "keep";
export interface Leftover { tab: string; names: string[]; ports: number[]; folder: string }

export function describeLeftover({ names, ports, folder }: Leftover) {
  const at = ports.length ? ` on port${ports.length > 1 ? "s" : ""} ${ports.join(", ")}` : "";
  return { what: names.join(", ") + at, where: folder.split(/[\\/]/).filter(Boolean).pop() ?? "" };
}

interface Backend { list: () => Promise<Leftover[]>; stop: (tab: string) => Promise<void>; wait: (ms: number) => Promise<void> }

// Agents end their own servers when they get the time, so look only after a while, and once more
// for one that is slow. Returns what is left and which tabs to ask about.
export async function afterClose(closed: string[], mode: LeftoverMode, { list, stop, wait }: Backend) {
  let left: Leftover[] = [], found: string[] = [];
  for (const ms of [4000, 8000]) {
    await wait(ms);
    left = await list();
    found = left.map(l => l.tab).filter(tab => closed.includes(tab));
    if (found.length) break;
  }
  if (mode === "stop" && found.length) {
    await Promise.all(found.map(tab => stop(tab)));
    left = await list();
  }
  return { ask: mode === "ask" ? found : [], left };
}
