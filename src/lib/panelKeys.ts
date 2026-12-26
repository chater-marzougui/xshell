export type PanelShortcut = "files" | "text" | "sketch";

type KeyInput = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

// Ctrl+Shift+P finds files, Ctrl+Shift+F searches text, Ctrl+Shift+D draws. Plain Ctrl+P belongs to the program while
// the terminal has focus: it is opencode's command menu and history in most shells.
export function panelShortcut(ev: KeyInput, { isMac, inTerminal }: { isMac: boolean; inTerminal: boolean }): PanelShortcut | null {
  if (ev.altKey || !(isMac ? ev.metaKey : ev.ctrlKey)) return null;
  const key = ev.key.toLowerCase();
  if (key === "p" && (ev.shiftKey || !inTerminal)) return "files";
  if (key === "f" && ev.shiftKey) return "text";
  if (key === "d" && ev.shiftKey) return "sketch";
  return null;
}
