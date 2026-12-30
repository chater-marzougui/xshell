// The messages of a team, for the picture of who talked to whom (components/team/TeamFlow.tsx).

// "you", "lead" for the orchestrator, or the id of a member's tab.
export type Party = string;
export interface Message { id: string; at: number; from: Party; to: Party; name: string; text: string } // `name`: of the member, for when it has left
export interface Lane { id: Party; name: string; gone?: boolean }

const KEPT = 200, LONGEST = 4000;
export const NO_MESSAGES: Message[] = [];

// `text` is "" for what the user typed in a tab, until it can be read from the chat.
export function record(log: Message[], message: Omit<Message, "id">): Message[] {
  const text = message.text.trim().slice(0, LONGEST);
  // The same answer, read twice.
  const before = [...log].reverse().find(m => m.from === message.from);
  if (text && message.from !== "you" && before?.to === message.to && before.text === text && !log.slice(log.indexOf(before)).some(m => m.to === message.from)) return log;
  return [...log, { ...message, text, id: crypto.randomUUID() }].slice(-KEPT);
}

// What the user typed in a tab is known now.
export function fill(log: Message[], to: Party, text: string | null): Message[] {
  const at = log.map(m => m.from === "you" && m.to === to && !m.text).lastIndexOf(true);
  // The last prompt may already be another one, that xshell typed.
  if (at < 0 || !text?.trim() || text.startsWith("[Team \"")) return log;
  return log.map((m, i) => i === at ? { ...m, text: text.trim().slice(0, LONGEST) } : m);
}
export const unread = (log: Message[], to: Party) => log.some(m => m.from === "you" && m.to === to && !m.text);

export const renamed = (log: Message[], from: Party, to: Party): Message[] =>
  log.some(m => m.from === from || m.to === from) ? log.map(m => ({ ...m, from: m.from === from ? to : m.from, to: m.to === from ? to : m.to })) : log;

export function lanes(log: Message[], members: { id: string; name: string }[]): Lane[] {
  const here = new Set(["you", "lead", ...members.map(m => m.id)]);
  const gone = new Map(log.flatMap(m => [m.from, m.to].filter(p => !here.has(p)).map(p => [p, m.name] as const)));
  return [{ id: "you", name: "You" }, { id: "lead", name: "Orchestrator" }, ...members, ...[...gone].map(([id, name]) => ({ id, name, gone: true }))];
}
