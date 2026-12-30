// Typing a prompt into an agent's tab for the user.
import { invoke } from "@tauri-apps/api/core";

interface Receiver { write: (data: string) => void; unsent: () => boolean; pasteMarks: () => boolean; drawn: () => boolean }
export type Sent = "sent" | "unsent" | "closed" | "empty";

const receivers = new Map<string, Receiver>();
const queues = new Map<string, Promise<unknown>>();
// Agents take an Enter that comes right after a paste for a part of it.
const BEFORE_ENTER_MS = 200;

export function receive(tabId: string, receiver: Receiver): () => void {
  receivers.set(tabId, receiver);
  return () => { if (receivers.get(tabId) === receiver) receivers.delete(tabId); };
}

export const isOpen = (tabId: string) => receivers.has(tabId);
// opencode is there seconds before its input field is; until then its screen is empty.
const LISTENS_MS = 1000;
const listening = new WeakMap<Receiver, number>();
export function acceptsText(tabId: string): boolean {
  const receiver = receivers.get(tabId);
  if (!receiver) return false;
  if (!receiver.pasteMarks() || !receiver.drawn()) { listening.delete(receiver); return false; }
  if (!listening.has(receiver)) listening.set(receiver, Date.now());
  return Date.now() - listening.get(receiver)! >= LISTENS_MS;
}
export const hasUnsent = (tabId: string) => !!receivers.get(tabId)?.unsent();
export const interrupt = (tabId: string) => receivers.get(tabId)?.write("\x1b");

// The user gave an agent a prompt themselves.
type Listener = (tabId: string, text?: string) => void; // `text`: unknown when it was typed in the tab
const listeners = new Set<Listener>();
export function onTalk(listener: Listener): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
export const userTalked = (tabId: string, text?: string) => listeners.forEach(l => l(tabId, text));

const clean = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").trim();

async function send(tabId: string, text: string, anyway: boolean): Promise<Sent> {
  const prompt = clean(text);
  if (!prompt) return "empty";
  // The shell around an agent stays when the agent ends, and would run the prompt as commands.
  const running = receivers.has(tabId) && await invoke<boolean>("terminal_is_busy", { id: tabId }).catch(() => false);
  const receiver = receivers.get(tabId);
  if (!running || !receiver) return "closed";
  if (receiver.unsent() && !anyway) return "unsent";
  receiver.write(receiver.pasteMarks() ? `\x1b[200~${prompt}\x1b[201~` : prompt.replace(/\s*\n\s*/g, " "));
  await new Promise(done => setTimeout(done, BEFORE_ENTER_MS));
  receiver.write("\r");
  return "sent";
}

// `anyway`: also when the user has unsent text there, which is then sent with it.
export function sendPrompt(tabId: string, text: string, anyway = false): Promise<Sent> {
  const turn = (queues.get(tabId) ?? Promise.resolve()).then(() => send(tabId, text, anyway));
  const settled = turn.catch(() => {}).then(() => { if (queues.get(tabId) === settled) queues.delete(tabId); });
  queues.set(tabId, settled);
  return turn;
}
