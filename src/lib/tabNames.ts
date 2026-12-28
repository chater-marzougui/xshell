import type { SessionInfo, Tab } from "../types";

export const tabName = (tab: Tab) => tab.customTitle || tab.sshHost || tab.title;

// The two lines of a tab. Shells are told apart by their project, chats by their title.
export function tabLabels(tab: Tab, project: string) {
  if (tab.sshHost) return { title: tabName(tab), subtitle: "SSH" };
  if (tab.customTitle) return { title: tab.customTitle, subtitle: project || (tab.shellMode === "raw" ? tab.title : "") };
  if (tab.runCommand) return { title: tab.title, subtitle: project };
  return tab.shellMode === "raw" ? { title: project || tab.title, subtitle: tab.title } : { title: tab.title, subtitle: project };
}

// An empty name, or the one that was `shown` before, leaves the automatic title in place.
export function nameTab(tab: Tab, name: string, shown?: string): Tab {
  const trimmed = name.trim();
  if (trimmed && trimmed === shown) return tab;
  return { ...tab, customTitle: trimmed || undefined };
}

// Takes over the chat's title. The name given to the tab stays, unless the user has since renamed
// the chat itself.
export function followSession(tab: Tab, session: SessionInfo): Tab {
  if (session.title === tab.title) return tab;
  return { ...tab, title: session.title, renamed: session.renamed, customTitle: session.renamed ? undefined : tab.customTitle };
}

// Position of the tab that a shortcut asks for. By physical key: on AZERTY the digits need Shift.
export function tabSlot(ev: Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "shiftKey" | "metaKey">, isMac: boolean): number | null {
  const digit = /^Digit([1-9])$/.exec(ev.code);
  const held = isMac ? ev.metaKey && !ev.altKey : ev.altKey && !ev.metaKey;
  return digit && held && !ev.ctrlKey && !ev.shiftKey ? Number(digit[1]) - 1 : null;
}
