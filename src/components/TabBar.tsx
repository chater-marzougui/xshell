import { Fragment, useState, useEffect, useRef, useLayoutEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X, Minus, Square, X as XIcon, Plus, ChevronDown, ChevronLeft, ChevronRight, Moon, Network, Pin, Users, Terminal as TerminalIcon, Command, Settings, Bot } from "lucide-react";
import { ShellIcon } from "./ShellIcon";
import { RunMenu } from "./RunMenu";
import { AGENT_IDS, AGENTS, AgentIcon, type AgentId } from "../agents";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { timeAgo, processSessions } from "../utils";
import type { ProjectCommand, ProjectInfo, ProjectSettings, SessionInfo, Tab, Group } from "../types";
import { getAvailableShells } from "../shells";
import { collectLeafIds } from "../layout";
import { Layers } from "lucide-react";
import { useDragReorder } from "../hooks/useDragReorder";
import { QuickActionsDialog } from "./QuickActionsDialog";
import { ClaudeChatIcon } from "./ClaudeChatIcon";
import { useProjectImage } from "../hooks/useProjectImage";
import { useAppearance } from "../lib/appearance";
import { iconColor, lineColors } from "../lib/projectColor";
import { canSleep } from "../lib/idleSleep";
import { groupStatus, type TabStatus } from "../lib/tabStatus";
import { WorkingSprite } from "./WorkingSprite";
import { tabLabels } from "../lib/tabNames";
import { canLead } from "../lib/team";
import { blocks, bundleAfterMove, bundleOf, putIn, type Bundle } from "../lib/bundles";
import type { BundleActions } from "../hooks/useBundles";
import { useTabShortcuts } from "../hooks/useTabShortcuts";
import { matches, shortcutLabel, useShortcuts, withKeys } from "../lib/shortcuts";

const STATUS_LABEL: Record<TabStatus, string> = { working: "Working", waiting: "Needs your attention", done: "Finished" };

function TabMenu({ x, y, items, onClose }: { x: number; y: number; items: ([string, () => void] | false | undefined)[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", onClose);
    return () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); window.removeEventListener("blur", onClose); };
  }, [onClose]);
  return (
    <div className="ctx-menu" role="menu" ref={ref} style={{ top: y, left: x }}>
      {items.map(item => item && <div key={item[0]} className="ctx-item" role="menuitem" onClick={() => { onClose(); item[1](); }}>{item[0]}</div>)}
    </div>
  );
}

// Enter or clicking elsewhere keeps the name, Escape drops it.
function RenameInput({ name, onDone, label = "Tab name", placeholder = "Automatic title" }: { name: string; onDone: (name: string | null) => void; label?: string; placeholder?: string }) {
  const [draft, setDraft] = useState(name);
  const done = useRef(false);
  const finish = (result: string | null) => { if (!done.current) { done.current = true; onDone(result); } };
  return (
    <input autoFocus className="tab-group-rename-input" aria-label={label} value={draft} placeholder={placeholder}
      onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={() => finish(draft)}
      onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter") finish(draft); else if (e.key === "Escape") finish(null); }}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} />
  );
}

// `of`: the tab, so that its working animation is the same wherever it is shown.
const NO_IDS: string[] = [];

export function StatusDot({ status, of }: { status?: TabStatus; of?: string }) {
  return status ? <span className={`tab-status tab-status-${status}`} role="status" aria-label={STATUS_LABEL[status]} title={STATUS_LABEL[status]}>{status === "working" && <WorkingSprite run={of} />}</span> : null;
}

function tabInitials(name: string): string {
  const parts = name.replace(/[^a-zA-Z0-9\s\-_.]/g, "").split(/[\s\-_.]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// A small version of the sidebar's project icon, sized for a tab. Shows the project image when set,
// otherwise an emoji / initials over the project's custom color. `linked` adds the ring that the old
// status dot used to convey (this tab's project is the one currently hovered/selected/linked).
export function TabProjectIcon({ iconValue, color, strength, name, linked }: { iconValue?: string; color?: string; strength?: number; name: string; linked: boolean }) {
  const imgSrc = useProjectImage(iconValue);
  const cls = `tab-project-icon ${linked ? "tab-project-icon-linked" : ""}`;
  if (imgSrc) return <div className={cls}><img src={imgSrc} className="tab-project-img" alt="" /></div>;
  return <div className={cls} style={{ background: iconColor(color, strength) }}>{iconValue || tabInitials(name)}</div>;
}

// A line in the color of each project in the tab, so tabs of one project are easy to spot.
function ProjectLine({ paths, projectIcons }: { paths: (string | undefined)[]; projectIcons: Record<string, ProjectSettings> }) {
  const { projectLine } = useAppearance();
  const colors = projectLine ? lineColors(paths, projectIcons) : [];
  return colors.length ? <span className="tab-project-line" aria-hidden="true">{colors.map(({ color, strength }, i) => <span key={i} style={{ "--project-color": color, ...(strength !== undefined && { "--project-strength": `${strength}%` }) } as React.CSSProperties} />)}</span> : null;
}

// Title, second line and icon of a tab, as the bar and the Ctrl+Tab list show it.
export function tabLook(tab: Tab, projectIcons: Record<string, ProjectSettings>, linked = false) {
  const settings = tab.projectPath ? projectIcons[tab.projectPath.toLowerCase()] : undefined;
  const project = settings?.customName || tab.projectName || "";
  const icon = tab.shellMode === "raw" ? <ShellIcon id={tab.shellId} size={14} className="tab-shell-icon" />
    : project ? <TabProjectIcon iconValue={settings?.icon} color={settings?.color} strength={settings?.colorStrength} name={project} linked={linked} />
    : <div className={`tab-dot ${linked ? "tab-dot-active" : ""}`} />;
  return { ...tabLabels(tab, project), icon };
}

// Tab bar shows tabs and groups interleaved. A group is one "entry" representing
// its bundled tabs; the individual tabs inside it don't appear standalone.
export type TabBarEntry = { kind: "tab"; id: string; tab: Tab } | { kind: "group"; id: string; group: Group };

interface TabBarProps {
  leftovers?: React.ReactNode;
  onSleep?: (tabId: string) => void; // ends its agent until the tab is opened
  onStayAwake?: (tabId: string, on: boolean) => void;
  visibleTabIds?: string[];
  tabStatus: Record<string, TabStatus>;
  tabs: Tab[];
  entries: TabBarEntry[];
  bundles?: Bundle[];
  bundleActions?: BundleActions;
  onNewTeam?: () => void;
  closingTabIds: Set<string>;
  activeTabId: string;
  selectedProject: ProjectInfo | null;
  hoveredProjectPath: string | null;
  linkedProjectPath: string | null;
  activeTabProject: ProjectInfo | null;
  openSessionIds: Set<string>;
  projectIcons: Record<string, ProjectSettings>;
  pinnedProjects: ProjectInfo[];
  sidebarCollapsed: boolean;
  defaultShell: string;
  updateAvailable: boolean;
  onExpandSidebar: () => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onReorderTabs: (tabs: Tab[]) => void;
  onNewChat: (project: ProjectInfo, agent?: AgentId) => void;
  onNewChatInActive: (agent?: AgentId) => void;
  installedAgents: Record<AgentId, boolean>;
  onNewShellInContext: (sshHost?: string) => void;
  onOpenSession: (session: SessionInfo, project: ProjectInfo) => void;
  onNewShell: (project: ProjectInfo | null, shellId: string, shellName: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onRunCommand: (project: ProjectInfo, name: string, command: string) => void;
  onSaveCommands: (path: string, commands: ProjectCommand[]) => void;
  onPinTab: (id: string, pinned: boolean) => void;
  onRenameTab: (id: string, name: string, shown: string) => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
}

function RecentSessionsDropdown({ project, displayName, openSessionIds, anchorRect, anchorEl, installedAgents, onPick, onPickShell, onPickHost, onNewChat, onNewTeam, onClose }: { onNewTeam?: () => void; project: ProjectInfo | null; displayName: string; openSessionIds: Set<string>; anchorRect: DOMRect; anchorEl: HTMLElement; installedAgents: Record<AgentId, boolean>; onPick: (s: SessionInfo) => void; onPickHost: (host: string) => void; onPickShell: (shellId: string, shellName: string) => void; onNewChat: (agent?: AgentId) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [hosts, setHosts] = useState<{ name: string; address: string }[]>([]);
  const [hostsOpen, setHostsOpen] = useState(false);
  useEffect(() => { invoke<{ name: string; address: string }[]>("list_ssh_hosts").then(setHosts).catch(() => {}); }, []);

  // Fetch fresh sessions on open (only when a project is in context)
  useEffect(() => {
    if (!project?.encoded_name) { setSessions([]); return; }
    invoke<SessionInfo[]>("get_sessions", { encodedName: project.encoded_name })
      .then(setSessions)
      .catch(() => setSessions([]));
  }, [project?.encoded_name]);

  // Close on click outside (ignore clicks on the anchor so toggling works)
  useEffect(() => {
    const handle = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (anchorEl.contains(target)) return;
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", handle, true);
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("pointerdown", handle, true); document.removeEventListener("keydown", handleKey); };
  }, [onClose, anchorEl]);

  // Filter out sessions that are already open in tabs
  const filtered = (sessions || []).filter(s => !openSessionIds.has(s.id));
  const sorted = processSessions(filtered).slice(0, 5);

  // Prefer opening rightward from the anchor (readable when anchor is far left).
  // Fall back to leftward anchoring only if the dropdown would overflow the viewport.
  const dropdownWidth = 280; // matches .tab-dropdown min-width
  const top = anchorRect.bottom + 4;
  const canOpenRight = anchorRect.left + dropdownWidth + 4 <= window.innerWidth;
  const positionStyle: React.CSSProperties = canOpenRight
    ? { top, left: Math.max(4, anchorRect.left) }
    : { top, right: Math.max(4, window.innerWidth - anchorRect.right) };

  const shells = getAvailableShells();
  // If there's no project, collapsing the shells makes no sense — there's nothing else in the dropdown.
  const [shellsOpen, setShellsOpen] = useState(!project);
  // With one agent installed the new-chat entry stays a single row for that agent; with
  // multiple it becomes a collapsible group like "Start new shell" (open by default — it
  // replaces the dropdown's primary action).
  const agents = AGENT_IDS.filter(id => installedAgents[id]).map(id => AGENTS[id]);
  const [agentsOpen, setAgentsOpen] = useState(true);

  return (
    <div className="tab-dropdown" ref={ref} style={positionStyle}>
      {onNewTeam && (
        <>
          <div className="tab-dropdown-item" onClick={() => { onNewTeam(); onClose(); }}>
            <Users size={14} className="tab-dropdown-shell-icon" />
            <div className="tab-dropdown-item-content"><div className="tab-dropdown-item-title tab-dropdown-title-ui">New team…</div></div>
          </div>
          <div className="tab-dropdown-divider" />
        </>
      )}
      {project && agents.length > 1 ? (
        <>
          <div className={`tab-dropdown-group-header ${agentsOpen ? "open" : ""}`} onClick={() => setAgentsOpen(v => !v)}>
            <ChevronRight size={11} className="tab-dropdown-group-chev" />
            <Bot size={11} />
            <span className="tab-dropdown-group-label">Start new Agent CLI</span>
            <span className="tab-dropdown-group-count">{agents.length}</span>
          </div>
          {agentsOpen && (
            <div className="tab-dropdown-group-body">
              {agents.map(a => (
                <div key={a.id} className="tab-dropdown-item tab-dropdown-item-nested" onClick={() => { onNewChat(a.id); onClose(); }}>
                  <AgentIcon agent={a.id} size={14} className={`tab-dropdown-shell-icon ${a.neutralIcon ? "tab-dropdown-icon-neutral" : ""}`} />
                  <div className="tab-dropdown-item-content">
                    <div className="tab-dropdown-item-title">{a.label} in {displayName}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="tab-dropdown-divider" />
        </>
      ) : project && (
        <>
          <div className="tab-dropdown-item" onClick={() => { onNewChat(agents[0]?.id); onClose(); }}>
            <AgentIcon agent={agents[0]?.id} size={14} className={`tab-dropdown-shell-icon ${agents[0]?.neutralIcon ? "tab-dropdown-icon-neutral" : ""}`} />
            <div className="tab-dropdown-item-content">
              <div className="tab-dropdown-item-title tab-dropdown-title-ui">New chat in {displayName}</div>
            </div>
          </div>
          <div className="tab-dropdown-divider" />
        </>
      )}
      <div className={`tab-dropdown-group-header ${shellsOpen ? "open" : ""}`} onClick={() => setShellsOpen(v => !v)}>
        <ChevronRight size={11} className="tab-dropdown-group-chev" />
        <TerminalIcon size={11} />
        <span className="tab-dropdown-group-label">{project ? "Start new shell" : "Start new shell in ~"}</span>
        <span className="tab-dropdown-group-count">{shells.length}</span>
      </div>
      {shellsOpen && (
        <div className="tab-dropdown-group-body">
          {shells.map(sh => (
            <div key={sh.id} className="tab-dropdown-item tab-dropdown-item-nested" onClick={() => { onPickShell(sh.id, sh.name); onClose(); }}>
              <ShellIcon id={sh.id} size={14} />
              <div className="tab-dropdown-item-content">
                <div className="tab-dropdown-item-title">{sh.name}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {hosts.length > 0 && (
        <div className={`tab-dropdown-group-header ${hostsOpen ? "open" : ""}`} onClick={() => setHostsOpen(v => !v)}>
          <ChevronRight size={11} className="tab-dropdown-group-chev" />
          <Network size={11} />
          <span className="tab-dropdown-group-label">Connect with SSH</span>
          <span className="tab-dropdown-group-count">{hosts.length}</span>
        </div>
      )}
      {hostsOpen && (
        <div className="tab-dropdown-group-body tab-dropdown-hosts">
          {hosts.map(h => (
            <div key={h.name} className="tab-dropdown-item tab-dropdown-item-nested" onClick={() => { onPickHost(h.name); onClose(); }}>
              <div className="tab-dropdown-item-content">
                <div className="tab-dropdown-item-title">{h.name}</div>
                {h.address && <div className="tab-dropdown-item-time truncate" title={h.address}>{h.address}</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {project && (
        <>
          <div className="tab-dropdown-divider" />
          <div className="tab-dropdown-header">Recent in {displayName}</div>
          {sessions === null && <div className="tab-dropdown-loading"><div className="spinner-small" /></div>}
          {sessions !== null && sorted.length === 0 && <div className="tab-dropdown-empty">{sessions.length === 0 ? "No sessions yet" : "All sessions are already open"}</div>}
          {sorted.map(s => (
            <div key={s.id} className="tab-dropdown-item" onClick={() => { onPick(s); onClose(); }}>
              <AgentIcon agent={s.agent} size={13} className={`tab-dropdown-prompt ${AGENTS[s.agent || "claude"].neutralIcon ? "tab-dropdown-icon-neutral" : ""}`} />
              <div className="tab-dropdown-item-content">
                <div className="tab-dropdown-item-title">{s.title}</div>
                <div className="tab-dropdown-item-time">{timeAgo(s.timestamp)}</div>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function TabTooltip({ text, rect }: { text: string; rect: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ top: rect.bottom + 6, left: -9999 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    const w = ref.current.offsetWidth;
    const half = w / 2;
    const preferred = rect.left + rect.width / 2;
    const left = Math.max(half + 4, Math.min(preferred, window.innerWidth - half - 4));
    setStyle({ top: rect.bottom + 6, left });
  }, [rect, text]);
  return <div className="tab-tooltip" ref={ref} style={style}>{text}</div>;
}

const NO_BUNDLES: Bundle[] = [];

export function TabBar({ onSleep, onStayAwake, visibleTabIds = NO_IDS, onPinTab, onRenameTab, leftovers, tabStatus, tabs, entries, bundles = NO_BUNDLES, bundleActions, onNewTeam, closingTabIds, activeTabId, selectedProject, hoveredProjectPath, linkedProjectPath, activeTabProject, openSessionIds, projectIcons, pinnedProjects, sidebarCollapsed, defaultShell, installedAgents, updateAvailable, onExpandSidebar, onSelectTab, onCloseTab, onReorderTabs, onNewChat, onNewChatInActive, onNewShellInContext, onOpenSession, onNewShell, onRenameGroup, onGoHome, onOpenSettings, onToggleSidebar, onRunCommand, onSaveCommands }: TabBarProps) {
  const appWindow = getCurrentWindow();
  const highlightPath = hoveredProjectPath || linkedProjectPath || selectedProject?.path || null;
  const [dropdown, setDropdown] = useState<{ rect: DOMRect; el: HTMLElement } | null>(null);
  const [tooltip, setTooltip] = useState<{ text: string; rect: DOMRect } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  useShortcuts();
  const quickKeys = shortcutLabel("quickActions").replace("Cmd", "⌘").replace(/\+(?=.)/g, " ");

  // Global Cmd/Ctrl+K (unless changed) toggles the tab search dialog. Capture-phase + preventDefault so
  // the active terminal (xterm) doesn't also see the keystroke as kill-to-end-of-line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matches("quickActions", e)) return;
      e.preventDefault();
      e.stopPropagation();
      setSearchOpen(v => !v);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const startRename = (id: string) => { setRenamingId(id); setTooltip(null); };
  // Back to typing in the terminal.
  const focusTerminal = () => requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return;
    [...document.querySelectorAll<HTMLElement>(".work-area .xterm-helper-textarea")].find(e => e.offsetParent)?.focus();
  });
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; tab?: Tab } | null>(null);
  const openMenu = (e: React.MouseEvent, id: string, tab?: Tab) => { e.preventDefault(); setTooltip(null); setMenu({ x: Math.min(e.clientX, window.innerWidth - 170), y: e.clientY, id, tab }); };
  const bundleItems = (id: string, tab?: Tab): ([string, () => void] | false)[] => {
    const entry = entries.find(e => e.id === id);
    if (!bundleActions || !entry || tab?.pinned) return [];
    const now = inBundle(entry);
    return [
      ["New tab group", () => startRename(bundleActions.create(id))],
      ...bundles.filter(b => b.id !== now).map(b => [`Add to ${b.name}`, () => bundleActions.put(id, b.id)] as [string, () => void]),
      !!now && !!tab && tab.shellMode !== "raw" && canLead(tab.agent) && [tab.leads ? "Stop being orchestrator" : "Make orchestrator", () => bundleActions.setLeader(now, tab.leads ? undefined : tab.id)],
      !!now && ["Remove from group", () => bundleActions.put(id, undefined)],
    ];
  };
  const [bundleMenu, setBundleMenu] = useState<{ x: number; y: number; bundle: Bundle } | null>(null);
  const inBundle = useCallback((e: TabBarEntry) => bundleOf(e, tabs, bundles), [tabs, bundles]);
  const shown = entries.filter(e => !bundles.find(b => b.id === inBundle(e))?.folded);
  const showSlots = useTabShortcuts(shown.map(e => e.id), onSelectTab, isMac);
  const slotNumber = (entry: TabBarEntry) => { const slot = shown.indexOf(entry); return showSlots && slot >= 0 && slot < 9 ? <span className="tab-slot">{slot + 1}</span> : null; };
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  // Reorder tabs/groups within the bar. We reorder at the entry level (treating each
  // group as an atomic slot), then expand back to a flat `tabs` array so the existing
  // entry-derivation in App.tsx reproduces the new order.
  const tabsOf = useCallback((newEntries: TabBarEntry[]): Tab[] | null => {
    const tabsById = new Map(tabs.map(t => [t.id, t]));
    const tabsByGroup = new Map<string, Tab[]>();
    for (const t of tabs) {
      if (t.groupId) {
        const list = tabsByGroup.get(t.groupId) || [];
        list.push(t);
        tabsByGroup.set(t.groupId, list);
      }
    }
    const next: Tab[] = [];
    for (const e of newEntries) {
      if (e.kind === "tab") {
        const t = tabsById.get(e.id);
        if (t) next.push(t);
      } else {
        // Group entry — splice in all member tabs together (preserves intra-group order).
        const members = tabsByGroup.get(e.id) || [];
        for (const t of members) next.push(t);
      }
    }
    return next.length === tabs.length ? next : null;
  }, [tabs]);
  const handleEntryReorder = useCallback((newEntries: TabBarEntry[], moved: TabBarEntry) => {
    const next = tabsOf(newEntries);
    if (!next) return;
    const bundle = bundleAfterMove(newEntries, moved, inBundle);
    onReorderTabs(bundle === inBundle(moved) ? next : putIn(next, moved.id, bundle));
  }, [tabsOf, inBundle, onReorderTabs]);

  // A bundle is dragged by its label, over the others and over single tabs.
  const pieces = useMemo(() => blocks(entries, inBundle), [entries, inBundle]);
  const pieceOf = (entry: TabBarEntry) => pieces.findIndex(p => p.includes(entry));
  const { dragIdx: dragBundle, overIdx: overPiece, onPointerDown: onBundlePointerDown } = useDragReorder<TabBarEntry[]>({
    items: pieces, direction: "horizontal", itemSelector: ".tab-bar-tabs [data-block]", mark: "data-block",
    onReorder: next => { const order = tabsOf(next.flat()); if (order) onReorderTabs(order); },
  });
  const bundleMoves = dragBundle !== null && overPiece !== null && overPiece !== dragBundle && overPiece !== dragBundle + 1;
  const lineAfterLast = bundleMoves && overPiece === pieces.length && <div className="tab-drop-line tab-drop-line-after" />;
  const lineBefore = (piece: number) => bundleMoves && overPiece === piece && <div className="tab-drop-line tab-drop-line-before" />;

  const { dragIdx, overIdx, onPointerDown: onEntryPointerDown } = useDragReorder<TabBarEntry>({
    items: entries,
    direction: "horizontal",
    itemSelector: ".tab-item[data-idx]",
    onReorder: handleEntryReorder,
  });

  const checkOverflow = () => {
    const el = scrollRef.current;
    if (!el) return;
    const hasOverflow = el.scrollWidth > el.clientWidth + 1;
    setOverflow({
      left: hasOverflow && el.scrollLeft > 2,
      right: hasOverflow && el.scrollLeft < el.scrollWidth - el.clientWidth - 2,
    });
  };

  useLayoutEffect(() => {
    checkOverflow();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(checkOverflow);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    el.addEventListener("scroll", checkOverflow);
    return () => { ro.disconnect(); el.removeEventListener("scroll", checkOverflow); };
  }, [tabs.length, bundles]);

  const scrollBy = (delta: number) => scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const active = el.querySelector(".tab-item.active") as HTMLElement | null;
    if (active) {
      const elRect = el.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.left < elRect.left) active.scrollIntoView({ block: "nearest", inline: "start", behavior: "smooth" });
      else if (activeRect.right > elRect.right) active.scrollIntoView({ block: "nearest", inline: "end", behavior: "smooth" });
    }
  }, [activeTabId]);

  const showTooltip = (text: string, el: HTMLElement) => setTooltip({ text, rect: el.getBoundingClientRect() });
  const hideTooltip = () => setTooltip(null);

  // The label before the first tab of a bundle. It folds and unfolds the tabs.
  const bundleLabel = (bundle: Bundle) => {
    const members = entries.filter(e => inBundle(e) === bundle.id);
    const ids = members.flatMap(e => e.kind === "group" ? collectLeafIds(e.group.layout) : [e.id]);
    const style = { "--bundle-color": bundle.color } as React.CSSProperties;
    if (renamingId === bundle.id) return (
      <div className="tab-bundle tab-bundle-rename" style={style}>
        <RenameInput name={bundle.name} label="Group name" placeholder="Group name" onDone={(name) => { if (name?.trim()) bundleActions?.rename(bundle.id, name.trim()); setRenamingId(null); focusTerminal(); }} />
      </div>
    );
    return (
      <button data-block={pieceOf(members[0])} onPointerDown={e => onBundlePointerDown(e, pieceOf(members[0]))} className={`tab-bundle ${dragBundle === pieceOf(members[0]) ? "tab-dragging" : ""} ${bundle.folded && members.some(e => e.id === activeTabId) ? "active" : ""}`} style={style} aria-expanded={!bundle.folded}
        onClick={() => { hideTooltip(); bundleActions?.fold(bundle.id); focusTerminal(); }} onContextMenu={(e) => { e.preventDefault(); hideTooltip(); setBundleMenu({ x: Math.min(e.clientX, window.innerWidth - 170), y: e.clientY, bundle }); }}
        onMouseEnter={(e) => showTooltip(bundle.folded ? "Show the tabs of this group" : "Fold this group", e.currentTarget)} onMouseLeave={hideTooltip}>
        {lineBefore(pieceOf(members[0]))}{bundle.folded && pieceOf(members[0]) === pieces.length - 1 && lineAfterLast}
        {bundle.team && <Users size={11} aria-label="Team" />}
        <span className="truncate">{bundle.name}</span>
        {bundle.folded && <><span className="tab-bundle-count">{ids.length}</span><StatusDot status={groupStatus(ids.map(id => tabStatus[id]))} of={ids.find(id => tabStatus[id] === "working")} /></>}
      </button>
    );
  };

  return (
    <div className="tab-bar">
      <button className="tb-sidebar-toggle" onClick={onToggleSidebar} onMouseEnter={(e) => showTooltip(sidebarCollapsed ? "Show sidebar" : "Hide sidebar", e.currentTarget)} onMouseLeave={hideTooltip} aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}>
        {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>
      <div className="tab-bar-scroll-wrapper">
        {overflow.left && (
          <button className="tab-scroll-btn tab-scroll-left" onClick={() => scrollBy(-200)}><ChevronLeft size={12} /></button>
        )}
        <div className="tab-bar-tabs" ref={scrollRef}>
          {entries.map((entry, i) => {
            const isDragging = dragIdx === i;
            const showDropBefore = dragIdx !== null && overIdx === i && overIdx !== dragIdx && overIdx !== dragIdx + 1;
            const showDropAfter = dragIdx !== null && overIdx === i + 1 && overIdx !== dragIdx && overIdx !== dragIdx + 1;
            const bundle = bundles.find(b => b.id === inBundle(entry));
            const label = bundle && (i === 0 || inBundle(entries[i - 1]) !== bundle.id) && bundleLabel(bundle);
            if (bundle?.folded) return label && <Fragment key={`bundle-${bundle.id}`}>{label}</Fragment>;
            const bundleLine = bundle && <span className="tab-bundle-line" style={{ background: bundle.color }} aria-hidden="true" />;
            if (entry.kind === "group") {
              const g = entry.group;
              const leafCount = collectLeafIds(g.layout).length;
              const isActive = g.id === activeTabId;
              const tooltipText = `${g.name} — ${leafCount} pane${leafCount === 1 ? "" : "s"}`;
              const isRenaming = renamingId === g.id;
              return (
                <Fragment key={g.id}>{label}<div data-idx={i} data-block={pieceOf(entry)} className={`tab-item tab-group-item ${isActive ? "active" : ""} ${isDragging ? "tab-dragging" : ""}`} onPointerDown={(e) => onEntryPointerDown(e, i)} onClick={() => { if (!isRenaming) onSelectTab(g.id); }} onDoubleClick={() => startRename(g.id)} onContextMenu={(e) => openMenu(e, g.id)} onMouseEnter={(e) => { if (!isRenaming) setTooltip({ text: tooltipText, rect: e.currentTarget.getBoundingClientRect() }); }} onMouseLeave={() => setTooltip(null)}>
                  {showDropBefore && <div className="tab-drop-line tab-drop-line-before" />}{!bundle && lineBefore(pieceOf(entry))}
                  <ProjectLine paths={collectLeafIds(g.layout).map(id => tabs.find(t => t.id === id)?.projectPath)} projectIcons={projectIcons} />
                  {bundleLine}
                  {slotNumber(entry)}
                  <Layers size={13} className="tab-group-icon" />
                  <div className="tab-item-text">
                    {isRenaming ? (
                      <RenameInput name={g.name} onDone={(name) => { if (name?.trim()) onRenameGroup(g.id, name.trim()); setRenamingId(null); }} />
                    ) : (
                      <span className="tab-item-title truncate">{g.name}</span>
                    )}
                    <span className="tab-item-project">{leafCount} panes</span>
                  </div>
                  <StatusDot status={groupStatus(collectLeafIds(g.layout).map(id => tabStatus[id]))} of={collectLeafIds(g.layout).find(id => tabStatus[id] === "working")} />
                  <div className="tab-item-close" onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onCloseTab(g.id); }}>
                    <X size={11} />
                  </div>
                  {showDropAfter && <div className="tab-drop-line tab-drop-line-after" />}{i === entries.length - 1 && lineAfterLast}
                </div></Fragment>
              );
            }
            const tab = entry.tab;
            const matches = highlightPath && tab.projectPath && tab.projectPath.toLowerCase() === highlightPath.toLowerCase();
            const isClosing = closingTabIds.has(tab.id);
            const isRawShell = tab.shellMode === "raw";
            const { title: displayTitle, subtitle: displaySubtitle, icon } = tabLook(tab, projectIcons, !!matches);
            const isRenaming = renamingId === tab.id;
            const tooltipText = `${displayTitle}${displaySubtitle ? ` — ${displaySubtitle}` : ""}${tab.asleep ? ". Asleep: open it to go on" : ""}`;
            return (
              <Fragment key={tab.id}>{label}<div data-idx={i} data-block={pieceOf(entry)} data-drag-id={tab.id} className={`tab-item ${tab.asleep ? "asleep" : ""} ${tab.id === activeTabId ? "active" : ""} ${isClosing ? "tab-closing" : ""} ${isRawShell ? "tab-raw-shell" : `tab-agent-${tab.agent || "claude"}`} ${isDragging ? "tab-dragging" : ""}`} onPointerDown={(e) => onEntryPointerDown(e, i)} onClick={() => { if (!isClosing && !isRenaming) onSelectTab(tab.id); }} onDoubleClick={() => { if (!isClosing) startRename(tab.id); }} onContextMenu={(e) => { if (isClosing) e.preventDefault(); else openMenu(e, tab.id, tab); }} onMouseEnter={(e) => { if (!isRenaming) setTooltip({ text: tooltipText, rect: e.currentTarget.getBoundingClientRect() }); }} onMouseLeave={() => setTooltip(null)}>
                {showDropBefore && <div className="tab-drop-line tab-drop-line-before" />}{!bundle && lineBefore(pieceOf(entry))}
                <ProjectLine paths={[tab.projectPath]} projectIcons={projectIcons} />
                {bundleLine}
                {slotNumber(entry)}
                {icon}
                <div className="tab-item-text">
                  {isRenaming
                    ? <RenameInput name={displayTitle} onDone={(name) => { if (name !== null) onRenameTab(tab.id, name, displayTitle); setRenamingId(null); if (tab.id === activeTabId) focusTerminal(); }} />
                    : <span className="tab-item-title truncate">{displayTitle}</span>}
                  {displaySubtitle && <span className="tab-item-project">{displaySubtitle}</span>}
                </div>
                <StatusDot status={tabStatus[tab.id]} of={tab.id} />
                {tab.asleep && <Moon size={11} className="tab-asleep" aria-label="Asleep" />}
                {tab.pinned
                  ? <Pin size={11} className="tab-pin" aria-label="Pinned" />
                  : <div className="tab-item-close" onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onCloseTab(tab.id); }}>
                      <X size={11} />
                    </div>}
                {showDropAfter && <div className="tab-drop-line tab-drop-line-after" />}{i === entries.length - 1 && lineAfterLast}
              </div></Fragment>
            );
          })}
        </div>
        {overflow.right && (
          <button className="tab-scroll-btn tab-scroll-right" onClick={() => scrollBy(200)}><ChevronRight size={12} /></button>
        )}
      </div>

      {(() => {
        const activeDisplayName = activeTabProject ? (projectIcons[activeTabProject.path.toLowerCase()]?.customName || activeTabProject.name) : null;
        const defaultShellName = activeTabProject
          ? `Open ${defaultShell} in ${activeDisplayName}`
          : `Open ${defaultShell} in home`;
        // The + button starts a new Claude Code session in the active project — the action that
        // used to live only behind the chevron dropdown's "New chat in …". With no active project
        // there's no cwd for a session, so it falls back to opening the default shell in home.
        const newChatTip = activeTabProject ? `New chat in ${activeDisplayName}` : defaultShellName;
        const dropdownTip = activeTabProject ? "New chat · recent sessions · shells" : "New shell";
        return (
          <div className="tab-actions">
            <button className="tab-action-btn" onClick={() => (activeTabProject ? onNewChatInActive() : onNewShellInContext())} onMouseEnter={(e) => showTooltip(newChatTip, e.currentTarget)} onMouseLeave={hideTooltip}>
              <Plus size={12} />
            </button>
            {activeTabProject && (
              <RunMenu key={activeTabProject.path} project={{ name: activeDisplayName!, path: activeTabProject.path }} commands={projectIcons[activeTabProject.path.toLowerCase()]?.commands ?? []}
                onRun={(name, command) => { onRunCommand(activeTabProject, name, command); focusTerminal(); }} onSave={(commands) => onSaveCommands(activeTabProject.path, commands)} showTooltip={showTooltip} hideTooltip={hideTooltip} />
            )}
            <button className={`tab-action-btn ${dropdown ? "active" : ""}`} onClick={(e) => { const el = e.currentTarget as HTMLElement; setDropdown(prev => prev ? null : { rect: el.getBoundingClientRect(), el }); }} onMouseEnter={(e) => showTooltip(dropdownTip, e.currentTarget)} onMouseLeave={hideTooltip}>
              <ChevronDown size={12} />
            </button>
          </div>
        );
      })()}

      {menu && (
        <TabMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
          ["Rename", () => startRename(menu.id)],
          menu.tab && [menu.tab.pinned ? "Unpin" : "Pin", () => onPinTab(menu.id, !menu.tab!.pinned)],
          !!onSleep && !!menu.tab && canSleep(menu.tab) && !visibleTabIds.includes(menu.id) && ["Sleep now", () => onSleep(menu.id)],
          !!onStayAwake && !!menu.tab && menu.tab.shellMode !== "raw" && [menu.tab.staysAwake ? "Let it sleep when idle" : "Always keep awake", () => onStayAwake(menu.id, !menu.tab!.staysAwake)],
          ...bundleItems(menu.id, menu.tab),
          !menu.tab?.pinned && ["Close", () => onCloseTab(menu.id)],
        ]} />
      )}
      {bundleMenu && (
        <TabMenu x={bundleMenu.x} y={bundleMenu.y} onClose={() => setBundleMenu(null)} items={[
          ["Rename", () => startRename(bundleMenu.bundle.id)],
          ["Change color", () => bundleActions?.recolor(bundleMenu.bundle.id)],
          [bundleMenu.bundle.folded ? "Unfold" : "Fold", () => bundleActions?.fold(bundleMenu.bundle.id)],
          !bundleMenu.bundle.team && ["Make it a team", () => bundleActions?.setTeam(bundleMenu.bundle.id, {})],
          !!bundleMenu.bundle.team && [bundleMenu.bundle.team.hidden ? "Show team panel" : "Hide team panel", () => bundleActions?.setTeam(bundleMenu.bundle.id, { hidden: !bundleMenu.bundle.team!.hidden })],
          ["Ungroup", () => bundleActions?.remove(bundleMenu.bundle.id)],
        ]} />
      )}
      <div className="tab-bar-drag" data-tauri-drag-region />

      {leftovers}

      <button className={`tb-search-btn ${searchOpen ? "active" : ""}`} onClick={() => setSearchOpen(v => !v)} onMouseEnter={(e) => showTooltip(withKeys("Quick Actions", "quickActions"), e.currentTarget)} onMouseLeave={hideTooltip} aria-label="Quick Actions">
        <Command size={13} />
        {quickKeys && <span className="tb-search-kbd">{quickKeys}</span>}
      </button>

      <button className={`tb-settings-btn ${activeTabId === "settings" ? "active" : ""}`} onClick={onOpenSettings} onMouseEnter={(e) => showTooltip(updateAvailable ? "Settings — update available" : "Settings", e.currentTarget)} onMouseLeave={hideTooltip} aria-label="Settings">
        <Settings size={15} />
        {updateAvailable && <span className="tb-settings-badge" title="Update available">+1</span>}
      </button>

      <div className="window-controls">
        <button className="wc-btn" onClick={() => appWindow.minimize()}><Minus size={13} /></button>
        <button className="wc-btn" onClick={() => appWindow.toggleMaximize()}><Square size={10} /></button>
        <button className="wc-btn wc-close" onClick={() => appWindow.close()}><XIcon size={13} /></button>
      </div>

      {dropdown && (
        <RecentSessionsDropdown project={activeTabProject} displayName={activeTabProject ? (projectIcons[activeTabProject.path.toLowerCase()]?.customName || activeTabProject.name) : ""} openSessionIds={openSessionIds} anchorRect={dropdown.rect} anchorEl={dropdown.el} installedAgents={installedAgents} onPick={(s) => activeTabProject && onOpenSession(s, activeTabProject)} onPickShell={(id, name) => onNewShell(activeTabProject, id, name)} onPickHost={onNewShellInContext} onNewChat={onNewChatInActive} onNewTeam={onNewTeam} onClose={() => setDropdown(null)} />
      )}

      {tooltip && <TabTooltip text={tooltip.text} rect={tooltip.rect} />}

      {searchOpen && (
        <QuickActionsDialog
          tabs={tabs}
          activeTabId={activeTabId}
          projectIcons={projectIcons}
          pinnedProjects={pinnedProjects}
          contextProject={activeTabProject}
          hoveredProjectPath={hoveredProjectPath}
          linkedProjectPath={linkedProjectPath}
          selectedProjectPath={selectedProject?.path || null}
          hasActiveTab={!!tabs.find(t => t.id === activeTabId)}
          installedAgents={installedAgents}
          onSelectTab={onSelectTab}
          onCloseTab={onCloseTab}
          onNewChat={onNewChat}
          onNewShell={onNewShell}
          onGoHome={onGoHome}
          onOpenSettings={onOpenSettings}
          onToggleSidebar={onToggleSidebar}
          onClose={() => setSearchOpen(false)}
        />
      )}
    </div>
  );
}
