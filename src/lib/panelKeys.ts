import { matches, type KeyInput } from "./shortcuts";

export type PanelShortcut = "files" | "text" | "sketch";

// By default Ctrl+Shift+P finds files, Ctrl+Shift+F searches text, Ctrl+Shift+D draws. Plain Ctrl+P belongs to the
// program while the terminal has focus: it is opencode's command menu and history in most shells.
export function panelShortcut(ev: KeyInput, { isMac, inTerminal }: { isMac: boolean; inTerminal: boolean }): PanelShortcut | null {
  if (matches("findFiles", ev, isMac) || (!inTerminal && matches("findFilesOutside", ev, isMac))) return "files";
  if (matches("searchText", ev, isMac)) return "text";
  if (matches("sketch", ev, isMac)) return "sketch";
  return null;
}
