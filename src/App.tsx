import { LeftoverButton, LeftoverQuestion } from "./components/Leftovers";
import { useLeftovers } from "./hooks/useLeftovers";
import type { LeftoverMode } from "./lib/leftovers";
import { followSession, nameTab, tabName } from "./lib/tabNames";
import { baseName, closeQuestion } from "./lib/closing";
import { moveInto } from "./lib/moveKeeping";
import { TerminalSlot } from "./components/TerminalSlot";
import { onPreviewFocus, pressInPreview, watchPreviewKeys, type FrameKey } from "./lib/previewFrame";
import { dropTab, unsaved } from "./lib/drafts";
import { useDiscardQuestion } from "./hooks/useDiscardQuestion";
import { useNoReload } from "./hooks/useNoReload";
import { waitingCount } from "./lib/badge";
import { useCloseGuard } from "./hooks/useCloseGuard";
import { useTaskbarBadge } from "./hooks/useTaskbarBadge";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { isRestorable, pinnedFirst, restored } from "./lib/pins";
import { putSettings, runProjectCommand } from "./lib/runCommands";
import { setShortcuts, type CustomShortcuts } from "./lib/shortcuts";
import { visibleNews } from "./lib/gitNews";
import { useRemoteNews } from "./hooks/useRemoteNews";
import { useIdleSleep } from "./hooks/useIdleSleep";
import { DEFAULT_SLEEP, sleepSettings, type SleepSettings } from "./lib/idleSleep";
import { TeamStrip } from "./components/team/TeamStrip";
import { useAgentFiles } from "./hooks/useAgentFiles";
import { useAgentLook } from "./hooks/useAgentLook";
import { RemoteNotice } from "./components/RemoteNotice";
import { listen } from "@tauri-apps/api/event";
import { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { load } from "@tauri-apps/plugin-store";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getDefaultShellId, getShellById } from "./shells";
import { Sidebar } from "./components/Sidebar";
import { TabBar } from "./components/TabBar";
import { loadAppearance } from "./lib/appearance";
import { TabSwitcher } from "./components/TabSwitcher";
import { HomeView } from "./components/HomeView";
import { TerminalTab } from "./components/TerminalTab";
import { SettingsView } from "./components/SettingsView";
import { useApplyTheme } from "./hooks/useTheme";
import { ProjectEditorDialog } from "./components/ProjectEditorDialog";
import { ProjectPicker } from "./components/ProjectPicker";
import { AgentPickerDialog } from "./components/AgentPickerDialog";
import { AGENT_IDS, AGENTS, type AgentId } from "./agents";
import type { ProjectCommand, ProjectInfo, ProjectSettings, SessionFolder, SessionInfo, Tab, Group, LayoutNode, SidebarItem, SidebarFolder } from "./types";
import { GroupView } from "./components/GroupView";
import { countLeaves, collectLeafIds, insertLeaf, removeLeaf, setRatioAt, swapLeaf, DropZone } from "./layout";
import { useUpdateCheck } from "./hooks/useUpdateCheck";
import { useTabStatus } from "./hooks/useTabStatus";
import { useBusyTabs } from "./hooks/useBusyTabs";
import { useBundles } from "./hooks/useBundles";
import { bundleOf, gathered, inOrder, putIn } from "./lib/bundles";
import { TeamDialog, type Picked } from "./components/team/TeamDialog";
import { useTeamWork } from "./hooks/useTeamWork";
import { leaderOf, membersOf } from "./lib/teamWork";
import { HandoverDialog, type Source } from "./components/team/HandoverDialog";
import { showFile } from "./lib/openFiles";
import { folderName } from "./lib/team";
import { TeamFlow } from "./components/team/TeamFlow";
import { NO_MESSAGES } from "./lib/teamLog";
import { TeamPanel } from "./components/team/TeamPanel";
import { useKeepAwake } from "./hooks/useKeepAwake";
import { alertText, type TabStatus } from "./lib/tabStatus";
import { dropPathsAt } from "./lib/pathDrag";
import { UpdateDialog } from "./components/UpdateDialog";

// Flatten sidebar items to an ordered list of project paths (folders expanded in place).
// Used to derive `savedPaths` for downstream code that doesn't care about folders.
function flattenSidebarPaths(layout: SidebarItem[]): string[] {
  const out: string[] = [];
  for (const item of layout) {
    if (item.kind === "project") out.push(item.path);
    else for (const p of item.projectPaths) out.push(p);
  }
  return out;
}

function removeProjectFromLayout(layout: SidebarItem[], path: string): SidebarItem[] {
  const pl = path.toLowerCase();
  const out: SidebarItem[] = [];
  for (const item of layout) {
    if (item.kind === "project") {
      if (item.path.toLowerCase() !== pl) out.push(item);
    } else {
      const kept = item.projectPaths.filter(p => p.toLowerCase() !== pl);
      if (kept.length > 0) out.push({ ...item, projectPaths: kept });
      // An empty folder is dropped entirely — no ghost folders sticking around.
    }
  }
  return out;
}

function addProjectToLayout(layout: SidebarItem[], path: string): SidebarItem[] {
  if (flattenSidebarPaths(layout).some(p => p.toLowerCase() === path.toLowerCase())) return layout;
  return [...layout, { kind: "project", path }];
}

// Overlay that paints a drop-zone rectangle (edge of a target pane) while a tab is
// being dragged. Computed from the target pane's live bounding rect + the zone.
function DropZoneOverlay({ targetTabId, zone }: { targetTabId: string; zone: "left" | "right" | "top" | "bottom" }) {
  const el = document.querySelector(`[data-group-leaf="${CSS.escape(targetTabId)}"]`) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const area = (el.closest(".work-area") as HTMLElement | null)?.getBoundingClientRect();
  if (!area) return null;
  const left = r.left - area.left;
  const top = r.top - area.top;
  const fullW = r.width, fullH = r.height;
  let box: React.CSSProperties = { left, top, width: fullW, height: fullH };
  if (zone === "left")   box = { left,                    top,                    width: fullW * 0.5, height: fullH };
  if (zone === "right")  box = { left: left + fullW * 0.5, top,                    width: fullW * 0.5, height: fullH };
  if (zone === "top")    box = { left,                    top,                    width: fullW,       height: fullH * 0.5 };
  if (zone === "bottom") box = { left,                    top: top + fullH * 0.5,  width: fullW,       height: fullH * 0.5 };
  return <div className="drop-zone-preview" style={box} />;
}

export default function App() {
  const [allProjects, setAllProjects] = useState<ProjectInfo[]>([]);
  const [savedPaths, setSavedPaths] = useState<string[]>([]);
  // Discord-style sidebar — top-level list of projects and folders-of-projects. `savedPaths`
  // is kept as a derived flat view (used by other components that just want "which projects
  // are pinned") but `sidebarLayout` is the source of truth for ordering + grouping.
  const [sidebarLayout, setSidebarLayout] = useState<SidebarItem[]>([]);
  const [projectIcons, setProjectIcons] = useState<Record<string, ProjectSettings>>({});
  const [userProjects, setUserProjects] = useState<ProjectInfo[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectInfo | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState("home");
  const [recentSessions, setRecentSessions] = useState<SessionInfo[]>([]);
  const [projectSessions, setProjectSessions] = useState<SessionInfo[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  // Lazy polling = only fetch git status while the panel is open (a single fetch fires at
  // session start so the activity-bar icon has something to show). Eager polling re-fetches
  // every 3s while the tab is active. Default lazy: most users only need fresh git data
  // when they're actually looking at it.
  const [gitLazyPolling, setGitLazyPolling] = useState(true);
  // Show git changes as a folder tree (default). Off = flat list with a dimmed path per file.
  const [gitChangesTree, setGitChangesTree] = useState(true);
  // When on (default), a newly opened agent terminal shows the file-explorer panel immediately.
  const [fileExplorerOnStart, setFileExplorerOnStart] = useState(true);
  const [notifications, setNotifications] = useState(true);
  const [checkRemote, setCheckRemote] = useState(true);
  const [leftoverMode, setLeftoverMode] = useState<LeftoverMode>("ask");
  const [keepAwake, setKeepAwake] = useState(true);
  const [askBeforeClosing, setAskBeforeClosing] = useState(true);
  const [showAgentFiles, setShowAgentFiles] = useState(true);
  const [idleSleep, setIdleSleep] = useState<SleepSettings>({ ...DEFAULT_SLEEP, on: false }); // on once the settings are loaded
  const [taskbarBadge, setTaskbarBadge] = useState(true);
  const [contextTreeEnabled, setContextTreeEnabled] = useState(true);
  // Both default to true: setting up the statusline hook is the meaningful gesture, the
  // toggles let the user hide either feature even with stats available.
  const [showRateLimitInSidebar, setShowRateLimitInSidebar] = useState(true);
  // Codex's twin of rate_limit_in_sidebar. Independent because the data source differs:
  // Claude's limits need the statusline hook, Codex's come straight from its rollout files
  // (so this toggle has no hook gate). The sidebar chip shows whichever agents are enabled
  // and have data; both share one popover.
  const [showRateLimitInSidebarCodex, setShowRateLimitInSidebarCodex] = useState(true);
  const [showSessionRowMetrics, setShowSessionRowMetrics] = useState(true);
  // Codex's twin of session_row_metrics — independent because the data sources differ:
  // Claude row metrics need the statusline hook, Codex reads its rollout files directly.
  const [showSessionRowMetricsCodex, setShowSessionRowMetricsCodex] = useState(true);
  // opencode's twin — its metrics come straight from opencode.db, no hook needed.
  const [showSessionRowMetricsOpencode, setShowSessionRowMetricsOpencode] = useState(true);
  // Replaces the project path in the Claude terminal header with a cost/context strip.
  // Only takes effect when the statusline hook has populated authoritative stats for the
  // session — without it there'd be nothing to show, so the header keeps the path.
  const [showTerminalHeaderStats, setShowTerminalHeaderStats] = useState(true);
  // Daily-cost chart + totals panel above the session list on the project page. Same
  // dependency on the statusline hook — the chart series comes from xshell-stats data.
  const [showProjectStatsChart, setShowProjectStatsChart] = useState(true);
  const [terminalBgColor, setTerminalBgColor] = useState("#1c1c1b");
  const [defaultTerminalFontSize, setDefaultTerminalFontSize] = useState(14);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  // Sets CLAUDE_CODE_NO_FLICKER=1 on every claude session so it uses the alternate-screen
  // buffer renderer. Default ON — flicker-free is what most users want; only flip if the
  // user wants scrollback-style output (or hits a renderer bug).
  const [fullscreenRendering, setFullscreenRendering] = useState(true);
  // Sets CLAUDE_CODE_FORCE_SYNC_OUTPUT=1 so claude wraps each TUI frame in DEC 2026
  // synchronized-output markers. xterm.js v5+ honors them and renders only complete
  // frames — fixes the "flying letters" residue where xterm would otherwise see
  // half-drawn intermediate frames. Default ON — strongly recommended.
  const [forceSyncOutput, setForceSyncOutput] = useState(true);
  // Use xterm.js's GPU-accelerated WebGL renderer. Default ON — it eliminates the subpixel
  // seams that show up in Claude Code's startup banner (half-block Unicode chars on the
  // DOM renderer pick up a faint horizontal line between the upper and lower halves) and
  // is generally smoother. Falls back to the DOM renderer if the host's GPU can't give us
  // a WebGL context.
  const [webglRendering, setWebglRendering] = useState(true);
  // CSS font weight applied to terminal text. 300 matches the original hardcoded value;
  // 400 reads heavier and helps compensate for the WebGL renderer's grayscale-only AA.
  const [terminalFontWeight, setTerminalFontWeight] = useState(400);
  // Spawn each restored tab's PTY on app launch instead of deferring until the user clicks the
  // tab. Default OFF — eager-init spawns every restored agent at once on launch (heavy, and
  // burns rate limits on sessions you may not open). Opt in via Settings; a persisted choice
  // overrides this default. The "Starting…" overlay covers the per-tab boot when deferred.
  const [eagerInitTabs, setEagerInitTabs] = useState(false);
  const [defaultShell, setDefaultShell] = useState<string>(getDefaultShellId());
  // Cost vs Tokens for the per-project stats panel. Global, not per-project — reflects what
  // the user cares about generally, not a trait of any one project.
  const [projectStatsView, setProjectStatsView] = useState<'cost' | 'tokens'>('cost');
  const theme = useApplyTheme(); // "dark" or "light"
  const [showProjectPicker, setShowProjectPicker] = useState(false);
  const [editingProjectPath, setEditingProjectPath] = useState<string | null>(null);
  // Which agent CLIs exist on this machine — gates every agent-choice surface (plus
  // button, dropdown group, default-agent setting). Until the probe lands we assume
  // Claude-only, which matches the app's pre-Codex behavior.
  const [installedAgents, setInstalledAgents] = useState<Record<AgentId, boolean>>(() => Object.fromEntries(AGENT_IDS.map(id => [id, id === "claude"])) as Record<AgentId, boolean>);
  // "ask" = show the agent picker dialog per new chat (only relevant with 2+ agents).
  const [defaultAgent, setDefaultAgent] = useState<"ask" | AgentId>("ask");
  // Project waiting on an agent choice — set when a new chat needs the picker dialog.
  const [agentPickerProject, setAgentPickerProject] = useState<ProjectInfo | null>(null);

  useEffect(() => {
    AGENT_IDS.forEach(id => {
      invoke<{ installed: boolean }>("detect_agent_binary", { binary: AGENTS[id].binary })
        .then(p => setInstalledAgents(prev => ({ ...prev, [id]: p.installed })))
        .catch(() => {});
    });
  }, []);
  // Update check — fetches GitHub Releases on mount; the result drives the red badge on the
  // Settings cog (Sidebar), the About page (SettingsView), and the on-start dialog.
  const updateInfo = useUpdateCheck();
  // One-time-per-version dialog — opens once per launch when GitHub has a newer release AND
  // the user hasn't already skipped that specific version. `lastSeenUpdateVersion` is loaded
  // from the store and re-written on "Skip this version".
  const [lastSeenUpdateVersion, setLastSeenUpdateVersion] = useState<string | null>(null);
  const [lastSeenLoaded, setLastSeenLoaded] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [updateDialogShown, setUpdateDialogShown] = useState(false);
  const tabsRef = useRef<Tab[]>([]);
  const activeTabIdRef = useRef<string>("home");

  useEffect(() => { tabsRef.current = tabs; }, [tabs]);
  useEffect(() => { activeTabIdRef.current = activeTabId; }, [activeTabId]);

  // Suppress the WebView's native right-click menu (Back / Reload / Save / Print) app-wide —
  // it's never useful in a desktop app and collides with our own context menus. Still allowed
  // on text fields so the OS cut/copy/paste menu works there.
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
      e.preventDefault();
    };
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // ── Initial load ──────────────────────────────────────────────────
  const [tabsRestored, setTabsRestored] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        await loadAppearance();
        const store = await load("settings.json", { defaults: {}, autoSave: true });
        const [paths, icons, savedTabs, savedGroups, gitLazy, bgColor, aot, shell, ctxEnabled, defFont, gitTree, fileExpOnStart, storedLayout, rlSidebar, rowMetrics, fsRender, termHeaderStats, projectStatsChart, statsView, syncOut, eagerInit, webgl, fontWeight, defAgent, rowMetricsCodex, rlSidebarCodex, rowMetricsOpencode, notify, leftover, remoteCheck, shortcuts, awake, askClose, badge, agentFiles, sleeping] = await Promise.all([
          store.get<string[]>("project_paths"),
          store.get<Record<string, ProjectSettings>>("project_icons"),
          store.get<Tab[]>("open_tabs"),
          store.get<Group[]>("open_groups"),
          store.get<boolean>("git_lazy_polling"),
          store.get<string>("terminal_bg_color"),
          store.get<boolean>("always_on_top"),
          store.get<string>("default_shell"),
          store.get<boolean>("context_tree_enabled"),
          store.get<number>("default_terminal_font_size"),
          store.get<boolean>("git_changes_tree"),
          store.get<boolean>("file_explorer_on_start"),
          store.get<SidebarItem[]>("sidebar_layout"),
          store.get<boolean>("rate_limit_in_sidebar"),
          store.get<boolean>("session_row_metrics"),
          store.get<boolean>("fullscreen_rendering_enabled"),
          store.get<boolean>("terminal_header_stats"),
          store.get<boolean>("project_stats_chart"),
          store.get<'cost' | 'tokens'>("project_stats_view"),
          store.get<boolean>("force_sync_output_enabled"),
          store.get<boolean>("eager_init_tabs"),
          store.get<boolean>("webgl_rendering_enabled"),
          store.get<number>("terminal_font_weight"),
          store.get<string>("default_agent"),
          store.get<boolean>("session_row_metrics_codex"),
          store.get<boolean>("rate_limit_in_sidebar_codex"),
          store.get<boolean>("session_row_metrics_opencode"),
          store.get<boolean>("notifications"),
          store.get<LeftoverMode>("closed_tab_programs"),
          store.get<boolean>("check_remote"),
          store.get<CustomShortcuts>("shortcuts"),
          store.get<boolean>("keep_awake"),
          store.get<boolean>("ask_before_closing"),
          store.get<boolean>("taskbar_badge"),
          store.get<boolean>("show_agent_files"),
          store.get<unknown>("idle_sleep"),
        ]);
        // Layout: prefer the explicit `sidebar_layout` if present; otherwise migrate
        // from the flat `project_paths` list by wrapping each path in a project item.
        let layout: SidebarItem[] = [];
        if (Array.isArray(storedLayout) && storedLayout.length > 0) {
          layout = storedLayout;
        } else if (paths && paths.length > 0) {
          layout = paths.map(p => ({ kind: "project" as const, path: p }));
        }
        setSidebarLayout(layout);
        // Derive the flat paths list from the layout so downstream code stays happy.
        const derivedPaths = flattenSidebarPaths(layout);
        if (derivedPaths.length) setSavedPaths(derivedPaths);
        else if (paths) setSavedPaths(paths);
        if (icons) setProjectIcons(icons);
        if (typeof gitLazy === "boolean") setGitLazyPolling(gitLazy);
        if (typeof bgColor === "string") setTerminalBgColor(bgColor);
        if (typeof aot === "boolean") setAlwaysOnTop(aot);
        if (typeof shell === "string") setDefaultShell(shell);
        if (typeof ctxEnabled === "boolean") setContextTreeEnabled(ctxEnabled);
        if (typeof defFont === "number" && defFont >= 8 && defFont <= 32) setDefaultTerminalFontSize(defFont);
        if (typeof rlSidebar === "boolean") setShowRateLimitInSidebar(rlSidebar);
        if (typeof rowMetrics === "boolean") setShowSessionRowMetrics(rowMetrics);
        if (typeof gitTree === "boolean") setGitChangesTree(gitTree);
        if (typeof fileExpOnStart === "boolean") setFileExplorerOnStart(fileExpOnStart);
        if (typeof notify === "boolean") setNotifications(notify);
        if (typeof remoteCheck === "boolean") setCheckRemote(remoteCheck);
        setShortcuts(shortcuts ?? {});
        if (typeof awake === "boolean") setKeepAwake(awake);
        if (typeof askClose === "boolean") setAskBeforeClosing(askClose);
        if (typeof badge === "boolean") setTaskbarBadge(badge);
        if (typeof agentFiles === "boolean") setShowAgentFiles(agentFiles);
        setIdleSleep(sleepSettings(sleeping));
        if (leftover === "ask" || leftover === "stop" || leftover === "keep") setLeftoverMode(leftover);
        if (typeof fsRender === "boolean") setFullscreenRendering(fsRender);
        if (typeof syncOut === "boolean") setForceSyncOutput(syncOut);
        if (typeof eagerInit === "boolean") setEagerInitTabs(eagerInit);
        if (typeof webgl === "boolean") setWebglRendering(webgl);
        if (typeof fontWeight === "number" && fontWeight >= 100 && fontWeight <= 700) setTerminalFontWeight(fontWeight);
        if (typeof termHeaderStats === "boolean") setShowTerminalHeaderStats(termHeaderStats);
        if (typeof projectStatsChart === "boolean") setShowProjectStatsChart(projectStatsChart);
        if (statsView === "cost" || statsView === "tokens") setProjectStatsView(statsView);
        if (defAgent === "ask" || (typeof defAgent === "string" && (AGENT_IDS as string[]).includes(defAgent))) setDefaultAgent(defAgent as "ask" | AgentId);
        if (typeof rowMetricsCodex === "boolean") setShowSessionRowMetricsCodex(rowMetricsCodex);
        if (typeof rlSidebarCodex === "boolean") setShowRateLimitInSidebarCodex(rlSidebarCodex);
        if (typeof rowMetricsOpencode === "boolean") setShowSessionRowMetricsOpencode(rowMetricsOpencode);
        // Restore only tabs that have a real sessionId (not abandoned "New Chat" tabs)
        if (savedTabs?.length) {
          const restorable = savedTabs.filter(isRestorable).map(restored);
          if (restorable.length) {
            // First, filter groups: keep only those whose leaves are all restorable.
            const restoredIds = new Set(restorable.map(t => t.id));
            const keptGroups: Group[] = [];
            if (savedGroups?.length) {
              for (const g of savedGroups) {
                const leaves = collectLeafIds(g.layout);
                if (leaves.length >= 2 && leaves.every(id => restoredIds.has(id))) keptGroups.push(g);
              }
            }
            const validGroupIds = new Set(keptGroups.map(g => g.id));
            // Then, scrub any orphaned groupId off a tab — a leftover from an earlier bug
            // where tabs kept a groupId pointing at a group that no longer exists.
            const scrubbed = restorable.map(t => (t.groupId && !validGroupIds.has(t.groupId)) ? { ...t, groupId: undefined } : t);
            setTabs(scrubbed);
            setGroups(keptGroups);
            let maxN = 0;
            for (const g of keptGroups) {
              const m = /^Group\s+(\d+)$/.exec(g.name);
              if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
            }
            groupCounterRef.current = maxN + 1;
          }
        }
      } catch (_) {}
      setTabsRestored(true);
      const [projects, sessions] = await Promise.all([
        invoke<ProjectInfo[]>("list_claude_projects").catch(() => [] as ProjectInfo[]),
        invoke<SessionInfo[]>("get_all_recent_sessions", { limit: 100 }).catch(() => [] as SessionInfo[]),
      ]);
      setAllProjects(projects);
      setRecentSessions(sessions);
      setInitialLoading(false);
    })();
  }, []);

  // ── Load the last skipped-update version from the store ───────────
  useEffect(() => {
    (async () => {
      try {
        const store = await load("settings.json", { defaults: {}, autoSave: true });
        const v = await store.get<string>("last_seen_update_version");
        if (typeof v === "string") setLastSeenUpdateVersion(v);
      } catch (_) {}
      setLastSeenLoaded(true);
    })();
  }, []);

  // Open the update dialog once per launch, only if the user hasn't already skipped this
  // exact version. `updateDialogShown` ensures it never re-opens within the same session
  // even if the hook re-renders.
  useEffect(() => {
    if (!lastSeenLoaded || updateDialogShown) return;
    if (updateInfo.loading || updateInfo.error) return;
    if (!updateInfo.updateAvailable || !updateInfo.latestVersion) return;
    if (lastSeenUpdateVersion === updateInfo.latestVersion) return;
    setUpdateDialogOpen(true);
    setUpdateDialogShown(true);
  }, [lastSeenLoaded, updateDialogShown, updateInfo.loading, updateInfo.error, updateInfo.updateAvailable, updateInfo.latestVersion, lastSeenUpdateVersion]);

  // Any close path through the dialog runs through here. Always persists `last_seen_update_version`
  // so the dialog won't fire again until GitHub ships a NEWER tag — the badge + About dot are
  // unaffected and stay until the bundled version actually catches up.
  const dismissUpdateDialog = useCallback(async () => {
    const v = updateInfo.latestVersion;
    setUpdateDialogOpen(false);
    if (!v) return;
    setLastSeenUpdateVersion(v);
    try {
      const store = await load("settings.json", { defaults: {}, autoSave: true });
      await store.set("last_seen_update_version", v);
    } catch (_) {}
  }, [updateInfo.latestVersion]);

  // ── Persist tabs whenever they change (after initial restore) ─────
  useEffect(() => {
    if (!tabsRestored) return;
    (async () => {
      try {
        const store = await load("settings.json", { defaults: {}, autoSave: true });
        await store.set("open_tabs", tabs);
      } catch (_) {}
    })();
  }, [tabs, tabsRestored]);

  // ── Derive user projects ──────────────────────────────────────────
  useEffect(() => {
    setUserProjects(savedPaths.map(path => {
      const found = allProjects.find(p => p.path.toLowerCase() === path.toLowerCase());
      if (found) return found;
      const name = path.split(/[\\/]/).filter(Boolean).pop() || path;
      return { name, path, encoded_name: "", session_count: 0, last_active: "" };
    }));
  }, [savedPaths, allProjects]);

  // ── Tab title sync: lightweight poll only when terminals are open ──
  useEffect(() => {
    if (tabs.length === 0) return;

    const syncTitles = async () => {
      // Distinct original-cased project paths across open tabs (encoding is case-sensitive).
      const origPaths = [...new Map(tabs.filter(t => t.projectPath).map(t => [t.projectPath!.toLowerCase(), t.projectPath!])).values()];
      const projectMap = new Map<string, ProjectInfo>();
      for (const p of allProjects) projectMap.set(p.path.toLowerCase(), p);

      for (const origPath of origPaths) {
        const pp = origPath.toLowerCase();
        // Prefer Claude's recorded encoded name; otherwise mirror the Rust encoding so the
        // poll also reaches Codex/Cursor-only projects (which carry no Claude encoded_name).
        const encodedName = projectMap.get(pp)?.encoded_name || origPath.replace(/[^a-zA-Z0-9]/g, "-");
        if (!encodedName) continue;
        try {
          const sessions = await invoke<SessionInfo[]>("get_sessions", { encodedName });
          setTabs(prev => {
            let changed = false;
            // Sessions already linked to an open tab — an unlinked tab must not claim them.
            const claimed = new Set(prev.map(t => t.sessionId).filter(Boolean) as string[]);
            const next = prev.map(tab => {
              if (tab.projectPath?.toLowerCase() !== pp) return tab;
              // Link an unlinked new-chat tab (Codex — which has no pre-created id — or a Cursor
              // tab whose create-chat fell back) to its freshly-created session: newest unclaimed
              // session of the same agent that appeared after the tab opened and already has a
              // real title (not the bare "Session <id>" fallback), so we rename straight to the
              // meaningful name instead of flashing an intermediate one.
              if (!tab.sessionId && tab.agent && tab.agent !== "claude") {
                const candidate = sessions
                  .filter(s => s.agent === tab.agent && !claimed.has(s.id) && !s.title.startsWith("Session ") && new Date(s.timestamp).getTime() >= (tab.createdAt ?? 0))
                  .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
                if (candidate) { claimed.add(candidate.id); changed = true; return { ...tab, sessionId: candidate.id, title: candidate.title }; }
                return tab;
              }
              // Linked tab: keep its title in sync — picks up `/rename`, ai-title, first-prompt alike.
              if (!tab.sessionId) return tab;
              const match = sessions.find(s => s.id === tab.sessionId);
              const followed = match ? followSession(tab, match) : tab;
              if (followed !== tab) changed = true;
              return followed;
            });
            return changed ? next : prev;
          });
        } catch (_) {}
      }
    };

    let running = false;
    const interval = setInterval(() => {
      if (running) return;
      running = true;
      syncTitles().finally(() => { running = false; });
    }, 5000);
    return () => clearInterval(interval);
  }, [tabs.length, allProjects]); // Only re-setup when tab count or projects change

  // ── Persistence ───────────────────────────────────────────────────
  const persistPaths = useCallback(async (paths: string[]) => {
    setSavedPaths(paths);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("project_paths", paths); } catch (_) {}
  }, []);

  // Central sidebar-layout mutator. Also refreshes the derived `savedPaths` and persists both
  // so old code paths (which still consume `savedPaths`) keep working.
  const persistSidebarLayout = useCallback(async (layout: SidebarItem[]) => {
    setSidebarLayout(layout);
    const paths = flattenSidebarPaths(layout);
    setSavedPaths(paths);
    try {
      const store = await load("settings.json", { defaults: {}, autoSave: true });
      await store.set("sidebar_layout", layout);
      await store.set("project_paths", paths);
    } catch (_) {}
  }, []);

  const persistIcons = useCallback(async (icons: Record<string, ProjectSettings>) => {
    setProjectIcons(icons);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("project_icons", icons); } catch (_) {}
  }, []);

  const persistGitLazyPolling = useCallback(async (enabled: boolean) => {
    setGitLazyPolling(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("git_lazy_polling", enabled); } catch (_) {}
  }, []);

  const persistGitChangesTree = useCallback(async (enabled: boolean) => {
    setGitChangesTree(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("git_changes_tree", enabled); } catch (_) {}
  }, []);

  const persistLeftoverMode = useCallback(async (mode: LeftoverMode) => {
    setLeftoverMode(mode);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("closed_tab_programs", mode); } catch (_) {}
  }, []);

  const persistCheckRemote = useCallback(async (enabled: boolean) => {
    setCheckRemote(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("check_remote", enabled); } catch (_) {}
  }, []);

  const persistKeepAwake = useCallback(async (enabled: boolean) => {
    setKeepAwake(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("keep_awake", enabled); } catch (_) {}
  }, []);

  const persistIdleSleep = useCallback(async (next: SleepSettings) => {
    setIdleSleep(next);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("idle_sleep", next); } catch (_) {}
  }, []);

  const persistShowAgentFiles = useCallback(async (enabled: boolean) => {
    setShowAgentFiles(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("show_agent_files", enabled); } catch (_) {}
  }, []);

  const persistAskBeforeClosing = useCallback(async (enabled: boolean) => {
    setAskBeforeClosing(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("ask_before_closing", enabled); } catch (_) {}
  }, []);

  const persistTaskbarBadge = useCallback(async (enabled: boolean) => {
    setTaskbarBadge(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("taskbar_badge", enabled); } catch (_) {}
  }, []);

  // lib/shortcuts holds them, for everything that listens to keys.
  const persistShortcuts = useCallback(async (custom: CustomShortcuts) => {
    setShortcuts(custom);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("shortcuts", custom); } catch (_) {}
  }, []);

  const persistNotifications = useCallback(async (enabled: boolean) => {
    setNotifications(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("notifications", enabled); } catch (_) {}
  }, []);

  const persistFileExplorerOnStart = useCallback(async (enabled: boolean) => {
    setFileExplorerOnStart(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("file_explorer_on_start", enabled); } catch (_) {}
  }, []);

  const persistContextTreeEnabled = useCallback(async (enabled: boolean) => {
    setContextTreeEnabled(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("context_tree_enabled", enabled); } catch (_) {}
  }, []);

  const persistShowRateLimitInSidebar = useCallback(async (enabled: boolean) => {
    setShowRateLimitInSidebar(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("rate_limit_in_sidebar", enabled); } catch (_) {}
  }, []);

  const persistShowRateLimitInSidebarCodex = useCallback(async (enabled: boolean) => {
    setShowRateLimitInSidebarCodex(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("rate_limit_in_sidebar_codex", enabled); } catch (_) {}
  }, []);

  const persistShowSessionRowMetrics = useCallback(async (enabled: boolean) => {
    setShowSessionRowMetrics(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("session_row_metrics", enabled); } catch (_) {}
  }, []);

  const persistShowSessionRowMetricsCodex = useCallback(async (enabled: boolean) => {
    setShowSessionRowMetricsCodex(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("session_row_metrics_codex", enabled); } catch (_) {}
  }, []);

  const persistShowSessionRowMetricsOpencode = useCallback(async (enabled: boolean) => {
    setShowSessionRowMetricsOpencode(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("session_row_metrics_opencode", enabled); } catch (_) {}
  }, []);

  const persistShowTerminalHeaderStats = useCallback(async (enabled: boolean) => {
    setShowTerminalHeaderStats(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("terminal_header_stats", enabled); } catch (_) {}
  }, []);

  const persistShowProjectStatsChart = useCallback(async (enabled: boolean) => {
    setShowProjectStatsChart(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("project_stats_chart", enabled); } catch (_) {}
  }, []);

  const persistDefaultTerminalFontSize = useCallback(async (size: number) => {
    const clamped = Math.max(8, Math.min(32, Math.round(size)));
    setDefaultTerminalFontSize(clamped);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("default_terminal_font_size", clamped); } catch (_) {}
  }, []);

  const persistTerminalBgColor = useCallback(async (color: string) => {
    setTerminalBgColor(color);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("terminal_bg_color", color); } catch (_) {}
  }, []);

  const persistAlwaysOnTop = useCallback(async (value: boolean) => {
    setAlwaysOnTop(value);
    try { await getCurrentWindow().setAlwaysOnTop(value); } catch (_) {}
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("always_on_top", value); } catch (_) {}
  }, []);

  const persistDefaultShell = useCallback(async (shellId: string) => {
    setDefaultShell(shellId);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("default_shell", shellId); } catch (_) {}
  }, []);

  const persistFullscreenRendering = useCallback(async (enabled: boolean) => {
    setFullscreenRendering(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("fullscreen_rendering_enabled", enabled); } catch (_) {}
  }, []);

  const persistProjectStatsView = useCallback(async (view: 'cost' | 'tokens') => {
    setProjectStatsView(view);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("project_stats_view", view); } catch (_) {}
  }, []);

  const persistForceSyncOutput = useCallback(async (enabled: boolean) => {
    setForceSyncOutput(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("force_sync_output_enabled", enabled); } catch (_) {}
  }, []);

  const persistEagerInitTabs = useCallback(async (enabled: boolean) => {
    setEagerInitTabs(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("eager_init_tabs", enabled); } catch (_) {}
  }, []);

  const persistWebglRendering = useCallback(async (enabled: boolean) => {
    setWebglRendering(enabled);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("webgl_rendering_enabled", enabled); } catch (_) {}
  }, []);

  const persistTerminalFontWeight = useCallback(async (weight: number) => {
    setTerminalFontWeight(weight);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("terminal_font_weight", weight); } catch (_) {}
  }, []);

  const persistDefaultAgent = useCallback(async (next: "ask" | AgentId) => {
    setDefaultAgent(next);
    try { const store = await load("settings.json", { defaults: {}, autoSave: true }); await store.set("default_agent", next); } catch (_) {}
  }, []);

  // Called by TerminalTab when a branched session is detected. Updates only the tab's
  // metadata — the PTY is already attached to the new sessionId's JSONL, so nothing else
  // needs to change.
  const handleSwitchTabToBranch = useCallback((tabId: string, newSessionId: string, newTitle: string) => {
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, sessionId: newSessionId, title: newTitle } : t));
  }, []);

  // Apply always-on-top on startup once the value has been restored from disk.
  useEffect(() => { getCurrentWindow().setAlwaysOnTop(alwaysOnTop).catch(() => {}); }, [alwaysOnTop]);


  // ── Navigation: fresh load on every navigate ──────────────────────
  const handleSelectProject = useCallback(async (project: ProjectInfo) => {
    setSelectedProject(project);
    setActiveTabId("home");
    // Prefer Claude's recorded encoded name; otherwise mirror the Rust encoding so projects
    // only ever used by Codex/Cursor/opencode (no ~/.claude entry) still list their sessions.
    const encodedName = project.encoded_name || project.path.replace(/[^a-zA-Z0-9]/g, "-");
    if (!encodedName) { setProjectSessions([]); return; }
    setSessionsLoading(true);
    try { setProjectSessions(await invoke<SessionInfo[]>("get_sessions", { encodedName })); } catch (_) { setProjectSessions([]); }
    setSessionsLoading(false);
  }, []);

  const handleGoHome = useCallback(async () => {
    setSelectedProject(null);
    setActiveTabId("home");
    setSessionsLoading(true);
    const [sessions, projects] = await Promise.all([
      invoke<SessionInfo[]>("get_all_recent_sessions", { limit: 100 }).catch(() => [] as SessionInfo[]),
      invoke<ProjectInfo[]>("list_claude_projects").catch(() => allProjects),
    ]);
    setRecentSessions(sessions);
    setAllProjects(projects);
    setSessionsLoading(false);
  }, [allProjects]);

  // ── Project management ────────────────────────────────────────────
  const handleToggleProject = useCallback(async (path: string) => {
    const exists = flattenSidebarPaths(sidebarLayout).some(p => p.toLowerCase() === path.toLowerCase());
    const next = exists ? removeProjectFromLayout(sidebarLayout, path) : addProjectToLayout(sidebarLayout, path);
    await persistSidebarLayout(next);
    if (exists && selectedProject?.path.toLowerCase() === path.toLowerCase()) setSelectedProject(null);
  }, [sidebarLayout, persistSidebarLayout, selectedProject]);

  const handleRemoveProject = useCallback(async (path: string) => {
    await persistSidebarLayout(removeProjectFromLayout(sidebarLayout, path));
    if (selectedProject?.path.toLowerCase() === path.toLowerCase()) { setSelectedProject(null); setActiveTabId("home"); }
  }, [sidebarLayout, persistSidebarLayout, selectedProject]);

  const handleSaveProjectSettings = useCallback(async (path: string, next: ProjectSettings) => {
    const key = path.toLowerCase();
    const existing = projectIcons[key] || {};
    // Editor only touches icon, color, its strength, customName and background; preserve folders that already exist.
    const entry: ProjectSettings = { ...existing, icon: next.icon, color: next.color, colorStrength: next.colorStrength, customName: next.customName, background: next.background };
    await persistIcons(putSettings(projectIcons, key, entry));
  }, [projectIcons, persistIcons]);

  const agentLook = useAgentLook({
    ready: tabsRestored, projects: userProjects, icons: projectIcons, setIcons: persistIcons,
    terminal: { background: terminalBgColor, fontSize: defaultTerminalFontSize, fontWeight: terminalFontWeight },
    setTerminal: t => { persistTerminalBgColor(t.background); persistDefaultTerminalFontSize(t.fontSize); persistTerminalFontWeight(t.fontWeight); },
  });

  const handleSaveFolders = useCallback(async (path: string, folders: SessionFolder[]) => {
    const key = path.toLowerCase();
    const existing = projectIcons[key] || {};
    const entry: ProjectSettings = { ...existing, folders: folders.length > 0 ? folders : undefined };
    await persistIcons(putSettings(projectIcons, key, entry));
  }, [projectIcons, persistIcons]);

  const handleSaveCommands = useCallback(async (path: string, commands: ProjectCommand[]) => {
    const key = path.toLowerCase();
    await persistIcons(putSettings(projectIcons, key, { ...projectIcons[key], commands: commands.length > 0 ? commands : undefined }));
  }, [projectIcons, persistIcons]);

  const handleBrowseFolder = useCallback(async () => {
    try {
      const selected = await open({ directory: true, multiple: false, title: "Select project folder" });
      if (selected && typeof selected === "string" && !flattenSidebarPaths(sidebarLayout).some(p => p.toLowerCase() === selected.toLowerCase())) {
        await persistSidebarLayout(addProjectToLayout(sidebarLayout, selected));
        setAllProjects(await invoke<ProjectInfo[]>("list_claude_projects"));
      }
    } catch (_) {}
  }, [sidebarLayout, persistSidebarLayout]);

  // ── Tab management ────────────────────────────────────────────────
  const handleOpenSession = useCallback((session: SessionInfo, project?: ProjectInfo) => {
    const existingTab = tabs.find(t => t.sessionId === session.id);
    if (existingTab) {
      if (existingTab.groupId) {
        // Tab lives inside a group — surface that group and focus the matching pane.
        setActiveTabId(existingTab.groupId);
        setActiveLeafByGroup(prev => ({ ...prev, [existingTab.groupId!]: existingTab.id }));
      } else {
        setActiveTabId(existingTab.id);
      }
      return;
    }
    // Unique tab id (not derived from session id) — otherwise, a tab that auto-switches
    // its sessionId after /branch would leave its original session id "free", and a later
    // re-open of that session would generate a colliding tab id.
    const tabId = `terminal-${session.id}-${Date.now().toString(36)}`;
    setTabs(prev => [...prev, { id: tabId, type: "terminal", title: session.title, sessionId: session.id, agent: session.agent, projectPath: session.project_path || project?.path || "", projectName: session.project_name || project?.name || "", lastActiveAt: Date.now() }]);
    setActiveTabId(tabId);
  }, [tabs]);

  // Add as tab without switching to it — stays on current view.
  const handleOpenSessionBackground = useCallback((session: SessionInfo, project?: ProjectInfo) => {
    const existingTab = tabs.find(t => t.sessionId === session.id);
    if (existingTab) return;
    const tabId = `terminal-${session.id}-${Date.now().toString(36)}`;
    setTabs(prev => [...prev, { id: tabId, type: "terminal", title: session.title, sessionId: session.id, agent: session.agent, projectPath: session.project_path || project?.path || "", projectName: session.project_name || project?.name || "", lastActiveAt: Date.now() }]);
  }, [tabs]);

  const handleNewChat = useCallback((project: ProjectInfo, agent?: AgentId) => {
    // Resolve which agent hosts the chat: explicit pick > single installed agent > the
    // user's default. With multiple agents and no default ("ask"), open the picker dialog
    // and re-enter with the chosen agent. Single-agent machines never see any of this.
    if (!agent) {
      const installed = AGENT_IDS.filter(a => installedAgents[a]);
      if (installed.length > 1) {
        if (defaultAgent !== "ask") agent = defaultAgent;
        else { setAgentPickerProject(project); return; }
      } else {
        agent = installed[0] ?? "claude";
      }
    }
    const tabId = `terminal-new-${Date.now()}`;
    const base = { id: tabId, type: "terminal" as const, title: "New Chat", projectPath: project.path, projectName: project.name, shellMode: "claude" as const, lastActiveAt: Date.now(), createdAt: Date.now() };
    if (agent === "claude") {
      // Pre-allocate a UUID and pass it to Claude via `--session-id`. Two wins over the old
      // `-n Chat-xxxxxx` approach: (1) we know the JSONL filename from the start, so the polling
      // sync can match by sessionId immediately instead of racing on customTitle; (2) Claude's
      // `ai-title` summary actually fires (it's suppressed when customTitle is set).
      setTabs(prev => [...prev, { ...base, sessionId: crypto.randomUUID(), agent: "claude" as const }]);
    } else {
      // Codex and Cursor can't pre-assign a session id, so spawn the agent bare in the project
      // cwd — instant, like Claude. The session id only exists once the agent writes it, so the
      // tab starts unlinked; the title-sync links it (and renames the tab) once a session with a
      // real title appears.
      setTabs(prev => [...prev, { ...base, agent }]);
    }
    setActiveTabId(tabId);
  }, [installedAgents, defaultAgent]);

  // Open a raw shell tab (no Claude wrapping) — disposable by design, not persisted across restart.
  // project === null → shell spawned in the user's home directory.
  const handleNewShell = useCallback((project: ProjectInfo | null, shellId: string, shellName: string, sshHost?: string, runCommand?: string) => {
    const tabId = `terminal-shell-${Date.now()}`;
    setTabs(prev => [...prev, { id: tabId, type: "terminal" as const, title: shellName, projectPath: project?.path || "", projectName: project?.name || "~", shellMode: "raw", shellId, sshHost, runCommand, runOnStart: !!runCommand, lastActiveAt: Date.now() }]);
    setActiveTabId(tabId);
  }, []);

  const [closingTabIds, setClosingTabIds] = useState<Set<string>>(new Set());

  const remote = useRemoteNews(tabs.flatMap(t => t.projectPath || []), tabsRestored && checkRemote);
  const leftovers = useLeftovers(tabs.map(t => t.id), tabsRestored, leftoverMode);

  // Every way to close a tab ends in one of these two, which ask before unsaved files are lost.
  const { beforeDiscarding, question: discardQuestion } = useDiscardQuestion();
  const handleCloseTab = useCallback((id: string) => {
    const group = groupsRef.current.find(g => g.id === id);
    if (!group && tabsRef.current.find(t => t.id === id)?.pinned) return;
    const paths = (group ? collectLeafIds(group.layout) : [id]).flatMap(tab => unsaved(tab)).map(u => u.path);
    beforeDiscarding(paths, () => closeTab(id));
  }, [beforeDiscarding]);
  const handleClosePane = useCallback((tabId: string) => beforeDiscarding(unsaved(tabId).map(u => u.path), () => closePaneInGroup(tabId)), [beforeDiscarding]);
  useNoReload();

  const closeTab = useCallback((id: string) => {
    // Group close: drop the group entry + all tabs that belong to it.
    const group = groupsRef.current.find(g => g.id === id);
    if (group) {
      const memberIds = collectLeafIds(group.layout);
      if (activeTabIdRef.current === id) setActiveTabId("home");
      memberIds.forEach(dropTab);
      setGroups(prev => prev.filter(g => g.id !== id));
      setTabs(prev => prev.filter(t => !memberIds.includes(t.id)));
      return;
    }
    // Standalone tab close (existing animated path).
    dropTab(id);
    setClosingTabIds(prev => new Set(prev).add(id));
    if (activeTabIdRef.current === id) {
      const idx = tabsRef.current.findIndex(t => t.id === id);
      const remaining = tabsRef.current.filter(t => t.id !== id);
      setActiveTabId(remaining.length > 0 ? remaining[Math.min(idx, remaining.length - 1)]?.id || "home" : "home");
    }
    setTimeout(() => {
      dropTab(id);
      setTabs(prev => prev.filter(t => t.id !== id));
      setClosingTabIds(prev => { const next = new Set(prev); next.delete(id); return next; });
    }, 180);
  }, []);

  const handleReorderProjects = useCallback(async (newPaths: string[]) => {
    await persistPaths(newPaths);
  }, [persistPaths]);

  void handleReorderProjects; // kept for any legacy callers; new Sidebar uses onLayoutChange.

  const handleReorderTabs = useCallback((newTabs: Tab[]) => {
    setTabs(newTabs);
  }, []);

  const [hoveredProjectPath, setHoveredProjectPath] = useState<string | null>(null);

  // Active terminal-tab count per project path (used for sidebar badges).
  const activeCountByProject = new Map<string, number>();
  for (const t of tabs) {
    if (t.projectPath) {
      const key = t.projectPath.toLowerCase();
      activeCountByProject.set(key, (activeCountByProject.get(key) || 0) + 1);
    }
  }
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const showSettings = activeTabId === "settings";
  const activeTab = tabs.find(t => t.id === activeTabId);
  const activeTabProjectPath = activeTab?.projectPath || null;

  // ── Groups (multi-pane split view) ────────────────────────────
  // A Group bundles up to 8 tabs into one "entry" in the tab bar, displaying them
  // in a binary-tree split layout. A tab is either standalone OR inside one group.
  const MAX_GROUP_LEAVES = 8;
  const [groups, setGroups] = useState<Group[]>([]);
  const showHome = !showSettings && !tabs.find(t => t.id === activeTabId) && !groups.find(g => g.id === activeTabId);

  // Persist groups whenever they change (after initial restore, same pattern as tabs).
  useEffect(() => {
    if (!tabsRestored) return;
    (async () => {
      try {
        const store = await load("settings.json", { defaults: {}, autoSave: true });
        await store.set("open_groups", groups);
      } catch (_) {}
    })();
  }, [groups, tabsRestored]);
  const groupsRef = useRef<Group[]>([]);
  useEffect(() => { groupsRef.current = groups; }, [groups]);
  // Which leaf inside an active group currently has focus (receives input).
  const [activeLeafByGroup, setActiveLeafByGroup] = useState<Record<string, string>>({});
  // Live drag state: which tab is being dragged, which leaf it's hovering over, which edge zone.
  const [dragOver, setDragOver] = useState<{ tabId: string; targetTabId: string | null; zone: DropZone | null } | null>(null);
  // Pointer position for rendering the floating drag ghost.
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const workAreaRef = useRef<HTMLDivElement>(null);
  const groupCounterRef = useRef(1);

  // Stable DOM host per terminal tab — owned imperatively so React's reconciliation never
  // destroys them. Each host receives a portal-rendered <TerminalTab/> and is physically
  // reparented into the right slot (or the parking area) after every layout render.
  const terminalHostsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const parkingRef = useRef<HTMLDivElement>(null);
  const ensureHost = useCallback((tabId: string) => {
    let host = terminalHostsRef.current.get(tabId);
    if (!host) {
      host = document.createElement("div");
      host.className = "terminal-host";
      host.dataset.terminalHost = tabId;
      host.style.width = "100%";
      host.style.height = "100%";
      host.style.display = "flex";
      terminalHostsRef.current.set(tabId, host);
    }
    return host;
  }, []);

  // Global capture-phase listener: when the user clicks anywhere inside a pane belonging
  // to a group, mark that leaf as the focused one. We do this at the document level so
  // xterm's own internal event handlers can't shadow it.
  useEffect(() => {
    const activatePane = (tgt: HTMLElement | null) => {
      if (!tgt) return;
      const pane = tgt.closest("[data-group-leaf]") as HTMLElement | null;
      if (!pane) return;
      const leafId = pane.getAttribute("data-group-leaf");
      if (!leafId) return;
      const tab = tabsRef.current.find(t => t.id === leafId);
      if (!tab?.groupId) return;
      setActiveLeafByGroup(prev => (prev[tab.groupId!] === leafId ? prev : { ...prev, [tab.groupId!]: leafId }));
    };
    const onDown = (e: PointerEvent) => activatePane(e.target as HTMLElement | null);
    document.addEventListener("pointerdown", onDown, true);
    const stop = onPreviewFocus(activatePane);
    return () => { document.removeEventListener("pointerdown", onDown, true); stop(); };
  }, []);

  useEffect(() => {
    const unlisten = listen<FrameKey>("frame-key", ({ payload }) => pressInPreview(payload));
    const stopKeys = watchPreviewKeys(keys => { invoke("take_frame_keys", { keys }).catch(() => {}); });
    return () => { unlisten.then(stop => stop()); stopKeys(); };
  }, []);

  // Tabs on screen right now: the active one, or every pane of the active group.
  const visibleTabIds = useMemo(() => {
    const group = groups.find(g => g.id === activeTabId);
    return group ? collectLeafIds(group.layout) : [activeTabId];
  }, [groups, activeTabId]);
  const pendingAlerts = useRef(new Map<string, object>());
  const alertUser = useCallback((tabId: string, status: TabStatus) => {
    const flash = () => { if (!document.hasFocus()) getCurrentWindow().requestUserAttention(UserAttentionType.Informational).catch(() => {}); };
    const tab = tabsRef.current.find(t => t.id === tabId);
    if (!notifications || !tab) { flash(); return; }
    // Reading the message takes a moment, in which the user may look at the tab or a newer alert may come.
    const alert = {};
    pendingAlerts.current.set(tabId, alert);
    const message = tab.shellMode === "raw" ? Promise.resolve(null)
      : invoke<string | null>("last_words", { agent: tab.agent || "claude", sessionId: tab.sessionId ?? "", projectPath: tab.projectPath ?? "", waiting: status === "waiting" }).catch(() => null);
    message.then(text => {
      if (pendingAlerts.current.get(tabId) !== alert) return;
      pendingAlerts.current.delete(tabId);
      invoke("notify", { tabId, ...alertText(tab, status, text) }).catch(flash);
    });
  }, [notifications]);
  const clearAlert = useCallback((tabId: string) => { pendingAlerts.current.delete(tabId); invoke("clear_notification", { tabId }).catch(() => {}); }, []);
  const { tabStatus, reporting, markAttention, reportStatus } = useTabStatus({ tabs, setTabs, visibleTabIds, onAlert: alertUser, onSeen: clearAlert });
  const { busy, reportOutput } = useBusyTabs(tabs, tabStatus);
  useKeepAwake(busy.length > 0, keepAwake);
  const change = useCallback((id: string, more: (tab: Tab) => Partial<Tab>) => setTabs(prev => prev.map(t => t.id === id ? { ...t, ...more(t) } : t)), []);
  const { sleepNow, question: sleepQuestion } = useIdleSleep({ settings: idleSleep, tabs, visible: visibleTabIds, status: tabStatus, reporting, busy: busy.map(t => t.id), sleep: id => change(id, t => ({ asleep: true, naps: (t.naps ?? 0) + 1, startNow: undefined })) });
  const wake = useCallback((id: string) => change(id, () => ({ asleep: undefined })), [change]);
  const closing = useCloseGuard(() => closeQuestion({ busy: askBeforeClosing ? busy.map(tabName) : [], unsaved: unsaved().map(u => baseName(u.path)) }));
  useTaskbarBadge(waitingCount(tabStatus, tabs.map(t => t.id)), taskbarBadge);

  // Files dragged in from the OS. The native event reports physical pixels.
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type !== "drop") return;
      dropPathsAt(payload.position.x / window.devicePixelRatio, payload.position.y / window.devicePixelRatio, payload.paths);
    });
    return () => { unlisten.then(stop => stop()); };
  }, []);

  // Bump lastActiveAt on the currently focused tab whenever activeTabId or the focused
  // leaf inside a group changes. Powers the "recent" sort in the tab search dialog.
  useEffect(() => {
    const group = groupsRef.current.find(g => g.id === activeTabId);
    const id = group ? (activeLeafByGroup[activeTabId] || collectLeafIds(group.layout)[0]) : activeTabId;
    if (!id) return;
    const now = Date.now();
    setTabs(prev => {
      const found = prev.find(t => t.id === id);
      if (!found) return prev;
      return prev.map(t => t.id === id ? { ...t, lastActiveAt: now } : t);
    });
  }, [activeTabId, activeLeafByGroup]);

  // After each render: park every terminal host in its current slot (or the parking div).
  // Drop obsolete hosts for tabs that no longer exist.
  useLayoutEffect(() => {
    const liveIds = new Set(tabs.map(t => t.id));
    for (const [id, host] of Array.from(terminalHostsRef.current.entries())) {
      if (!liveIds.has(id)) {
        host.remove();
        terminalHostsRef.current.delete(id);
        continue;
      }
      const slot = document.querySelector(`[data-terminal-slot="${CSS.escape(id)}"]`) as HTMLElement | null;
      const target = slot || parkingRef.current;
      if (target && host.parentElement !== target) moveInto(target, host);
    }
  });

  // Derived: tab bar entries. A tab with groupId doesn't appear standalone — its group does.
  // Walking tabs in order yields a deterministic, order-preserving set of entries.
  // Memoized so the array reference is stable when tabs/groups don't change — the drag-reorder
  // hook in TabBar uses this as its `items` and would otherwise thrash its effect on every render.
  type Entry = { kind: "tab"; id: string; tab: Tab } | { kind: "group"; id: string; group: Group };
  const [bundles, bundleActions] = useBundles(tabs, setTabs, tabsRestored);
  const entries: Entry[] = useMemo(() => {
    const seen = new Set<string>();
    const out: Entry[] = [];
    for (const t of tabs) {
      if (t.groupId) {
        if (seen.has(t.groupId)) continue;
        const g = groups.find(gr => gr.id === t.groupId);
        if (!g) continue; // orphaned groupId — defensive skip
        seen.add(t.groupId);
        out.push({ kind: "group", id: g.id, group: g });
      } else {
        out.push({ kind: "tab", id: t.id, tab: t });
      }
    }
    return gathered(pinnedFirst(out), e => bundleOf(e, tabs, bundles));
  }, [tabs, groups, bundles]);

  // ── Teams ─────────────────────────────────────────────────────────
  const [teamDialog, setTeamDialog] = useState<{ id?: string } | null>(null); // with an id: adds to that team
  const [handoverOf, setHandoverOf] = useState<string | null>(null); // the team whose dialog is open
  const [flow, setFlow] = useState<string | null>(null); // the team whose messages show in place of the terminal
  useEffect(() => setFlow(null), [activeTabId, activeLeafByGroup]);
  const teamAt = tabs.find(t => t.id === (groups.some(g => g.id === activeTabId) ? activeLeafByGroup[activeTabId] ?? visibleTabIds[0] : activeTabId));
  const team = bundles.find(b => b.team && !teamAt?.pinned && b.id === teamAt?.bundleId);
  // An agent's tab for a project: starts at once, also when nobody looks at it.
  const agentTab = (project: { name: string; path: string }, agent: AgentId, over: Partial<Tab> = {}): Tab => ({
    id: `terminal-team-${crypto.randomUUID()}`, type: "terminal", title: "New Chat", projectPath: project.path, projectName: project.name, shellMode: "claude", agent, startNow: true,
    lastActiveAt: Date.now(), createdAt: Date.now(), ...(agent === "claude" && { sessionId: crypto.randomUUID() }), ...over,
  });
  // Puts the chosen chats in a team, opening those that are not open, and shows the first.
  const joinTeam = (picked: Picked[], name: string, id?: string, leader?: Picked) => {
    const members = [...(leader ? [leader] : []), ...picked].map(({ project, choice, session }) => {
      const at = choice.indexOf(":"), kind = choice.slice(0, at), value = choice.slice(at + 1);
      const open = tabsRef.current.find(t => kind === "open" ? t.id === value : kind === "past" && t.sessionId === value);
      if (open) return { id: open.id, entry: open.groupId ?? open.id };
      return { made: session ? agentTab(project, (session.agent ?? "claude") as AgentId, { sessionId: session.id, title: session.title }) : agentTab(project, kind === "new" ? value as AgentId : "claude") };
    });
    const gather = (prev: Tab[], bundleId: string) => members.reduce((all, m) => m.made ? [...all, { ...m.made, bundleId }]
      : putIn(all.map(t => t.id === m.id ? { ...t, pinned: false } : t), m.entry!, bundleId), prev);
    const lead = leader && (members[0].made?.id ?? members[0].id);
    const join = (prev: Tab[], bundleId: string) => { const all = gather(prev, bundleId); return lead ? all.map(t => t.id === lead ? { ...t, leads: true } : t) : all; };
    if (id) setTabs(prev => join(prev, id)); else bundleActions.createTeam(name, join);
    const first = members[0];
    if (first) setActiveTabId(first.made?.id ?? first.entry!);
  };
  // A fresh tab in the place of the old one, with its chat or a new one. The old chat stays in the history.
  const replaceTab = (id: string, keepChat: boolean): string | null => {
    const old = tabsRef.current.find(t => t.id === id);
    if (!old) return null;
    const { customTitle, bundleId, groupId, leads, source, sessionId, title } = old;
    const next = agentTab({ name: old.projectName ?? "", path: old.projectPath ?? "" }, old.agent ?? "claude", { customTitle, bundleId, groupId, leads, source, ...(keepChat && sessionId && { sessionId, title }) });
    dropTab(id);
    setTabs(prev => prev.map(t => t.id === id ? next : t));
    setGroups(prev => prev.map(g => g.id === groupId ? { ...g, layout: swapLeaf(g.layout, id, next.id) } : g));
    if (groupId) setActiveLeafByGroup(prev => prev[groupId] === id ? { ...prev, [groupId]: next.id } : prev);
    if (activeTabIdRef.current === id) setActiveTabId(next.id);
    return next.id;
  };
  const inUse = tabs.find(t => t.id === activeTabId) ? activeTabId : activeLeafByGroup[activeTabId] ?? null;
  useAgentFiles({ ready: tabsRestored, on: showAgentFiles, tabs, active: inUse });
  const teamWork = useTeamWork({ ready: tabsRestored, tabs, bundles, tabStatus, reporting, projects: projectIcons, unsaved: id => unsaved(id).length > 0, replace: replaceTab });
  // Older chats: an open one stays where it is, one from history gets a tab, which starts when it is asked.
  const beginHandover = async (teamId: string, words: string, sources: Source[]) => {
    setHandoverOf(null);
    const open = new Map(sources.flatMap(s => s.tab ? [[s.tab.id, s.last] as const] : []));
    const made = sources.flatMap(({ tab, session: s, last }) => tab || !s ? [] : [agentTab({ name: folderName(s.project_path), path: s.project_path }, (s.agent ?? "claude") as AgentId, { sessionId: s.id, title: s.title, bundleId: teamId, startNow: undefined, source: { team: teamId, close: true, last } })]);
    setTabs(prev => [...prev.map(t => open.has(t.id) ? { ...t, source: { team: teamId, close: false, last: open.get(t.id) } } : t), ...made]);
    await teamWork.handover(teamId, words);
  };
  const endHandover = (teamId: string, done: boolean) => {
    teamWork.endHandover(teamId, done);
    const asked = tabsRef.current.filter(t => t.source?.team === teamId);
    setTabs(prev => prev.map(t => t.source?.team === teamId ? { ...t, source: undefined } : t));
    for (const t of asked) if (t.source!.close && !unsaved(t.id).length) closeTab(t.id);
  };
  const openNotes = async (leader: Tab, notes: string) => {
    const root = leader.projectPath ?? "";
    const [found] = await invoke<(string | null)[]>("resolve_paths", { root, printed: [notes] }).catch(() => [null]);
    if (!found) return false;
    handleSelectTab(leader.id);
    showFile(leader.id, found);
    return true;
  };
  const renewChat = (id: string) => beforeDiscarding(unsaved(id).map(u => u.path), () => {
    const next = replaceTab(id, false);
    if (next) teamWork.moved(id, next);
  });

  // Dissolve a group when it has 0 or 1 leaves left; 1-leaf groups are pointless.
  useEffect(() => {
    const dissolved: string[] = [];
    const updatedTabs: Tab[] = [];
    let changed = false;
    for (const g of groups) {
      const leaves = collectLeafIds(g.layout);
      if (leaves.length <= 1) {
        dissolved.push(g.id);
        changed = true;
      }
    }
    if (!changed) return;
    for (const t of tabs) {
      if (t.groupId && dissolved.includes(t.groupId)) updatedTabs.push({ ...t, groupId: undefined });
      else updatedTabs.push(t);
    }
    setTabs(updatedTabs);
    setGroups(prev => prev.filter(g => !dissolved.includes(g.id)));
    // If the active entry was a dissolved group, switch to the remaining leaf (or home).
    if (dissolved.includes(activeTabIdRef.current)) {
      const survivors = tabs.filter(t => t.groupId && dissolved.includes(t.groupId));
      setActiveTabId(survivors[0]?.id || "home");
    }
  }, [groups, tabs]);

  // Drop a tab into the current work area. If `targetTabId` is a standalone tab, a new
  // group is created containing both. If it's inside a group, the dragged tab is inserted.
  const performDrop = useCallback((draggedTabId: string, targetTabId: string, zone: DropZone) => {
    if (draggedTabId === targetTabId) return;
    const dragged = tabsRef.current.find(t => t.id === draggedTabId);
    const target = tabsRef.current.find(t => t.id === targetTabId);
    if (!dragged || !target) return;
    if (dragged.groupId) return; // Already in a group — not allowed to re-add without removing first.

    if (target.groupId) {
      // Insert into the target's existing group.
      const group = groupsRef.current.find(g => g.id === target.groupId);
      if (!group) return;
      if (countLeaves(group.layout) >= MAX_GROUP_LEAVES) return;
      const newLayout = insertLeaf(group.layout, targetTabId, draggedTabId, zone);
      setGroups(prev => prev.map(g => g.id === group.id ? { ...g, layout: newLayout } : g));
      setTabs(prev => prev.map(t => t.id === draggedTabId ? { ...t, groupId: group.id, bundleId: target.bundleId } : t));
      setActiveTabId(group.id);
      setActiveLeafByGroup(prev => ({ ...prev, [group.id]: draggedTabId }));
    } else {
      // Both tabs are standalone → create a new group with both.
      const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const name = `Group ${groupCounterRef.current++}`;
      const direction: "col" | "row" = zone === "left" || zone === "right" ? "col" : "row";
      const draggedLeaf: LayoutNode = { kind: "leaf", tabId: draggedTabId };
      const targetLeaf: LayoutNode = { kind: "leaf", tabId: targetTabId };
      const children: [LayoutNode, LayoutNode] = zone === "left" || zone === "top"
        ? [draggedLeaf, targetLeaf]
        : [targetLeaf, draggedLeaf];
      const layout: LayoutNode = { kind: "split", direction, children, ratio: 0.5 };
      setGroups(prev => [...prev, { id, name, layout }]);
      setTabs(prev => prev.map(t => (t.id === draggedTabId || t.id === targetTabId) ? { ...t, groupId: id, bundleId: target.bundleId } : t));
      setActiveTabId(id);
      setActiveLeafByGroup(prev => ({ ...prev, [id]: draggedTabId }));
    }
  }, []);

  // Close a pane in a group — removes the underlying tab entirely (matches the
  // expectation that × closes that terminal, not just ejects it).
  const closePaneInGroup = useCallback((tabId: string) => {
    const tab = tabsRef.current.find(t => t.id === tabId);
    if (!tab?.groupId) return;
    const group = groupsRef.current.find(g => g.id === tab.groupId);
    if (!group) return;
    const nextLayout = removeLeaf(group.layout, tabId);
    if (nextLayout) {
      setGroups(prev => prev.map(g => g.id === group.id ? { ...g, layout: nextLayout } : g));
      // If the closed pane was the focused leaf, advance focus to another surviving leaf.
      setActiveLeafByGroup(prev => {
        if (prev[group.id] !== tabId) return prev;
        const survivors = collectLeafIds(nextLayout).filter(id => id !== tabId);
        const next = { ...prev };
        if (survivors.length) next[group.id] = survivors[0];
        else delete next[group.id];
        return next;
      });
    } else {
      setGroups(prev => prev.filter(g => g.id !== group.id));
      setActiveLeafByGroup(prev => { const n = { ...prev }; delete n[group.id]; return n; });
    }
    dropTab(tabId);
    setTabs(prev => prev.filter(t => t.id !== tabId));
  }, []);

  // Adjust a split's ratio at the given path in the active group's layout tree.
  const updateGroupRatio = useCallback((groupId: string, path: number[], ratio: number) => {
    setGroups(prev => prev.map(g => {
      if (g.id !== groupId) return g;
      const next = setRatioAt(g.layout, path, ratio);
      return { ...g, layout: next };
    }));
  }, []);

  // ── Drag from tab bar → drop on a pane in the work area ───────
  // One pointerdown listener at the app level. It avoids touching useDragReorder so
  // intra-tab-bar reordering still works; once the pointer leaves the tab bar, we
  // enter split-drag mode and start painting drop zones over the pane under the cursor.
  useEffect(() => {
    let startTabId: string | null = null;
    let startX = 0, startY = 0;
    let dragging = false;

    // Find which leaf pane (and which zone of it) the pointer is over.
    const zoneAt = (x: number, y: number): { targetTabId: string | null; zone: DropZone | null } => {
      const area = workAreaRef.current;
      if (!area) return { targetTabId: null, zone: null };
      const areaRect = area.getBoundingClientRect();
      if (x < areaRect.left || x > areaRect.right || y < areaRect.top || y > areaRect.bottom) {
        return { targetTabId: null, zone: null };
      }
      // Pane-aware: if the active entry is a group, we want the specific pane the user
      // is over. Single-tab work areas carry a data-group-leaf on the wrapper.
      const hits = document.elementsFromPoint(x, y);
      let paneEl: HTMLElement | null = null;
      for (const el of hits) {
        const e = el as HTMLElement;
        if (e.dataset && e.dataset.groupLeaf) { paneEl = e; break; }
      }
      if (!paneEl) return { targetTabId: null, zone: null };
      const r = paneEl.getBoundingClientRect();
      const relX = (x - r.left) / r.width;
      const relY = (y - r.top) / r.height;
      // Split the pane into 4 triangles by its diagonals — every point inside the pane
      // falls into exactly one zone, so there's no dead middle.
      const dx = relX - 0.5;
      const dy = relY - 0.5;
      const zone: DropZone = Math.abs(dx) > Math.abs(dy)
        ? (dx < 0 ? "left" : "right")
        : (dy < 0 ? "top" : "bottom");
      return { targetTabId: paneEl.dataset.groupLeaf || null, zone };
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const tgt = e.target as HTMLElement | null;
      if (!tgt || tgt.closest(".tab-item-close")) return;
      const item = tgt.closest(".tab-item[data-drag-id]") as HTMLElement | null;
      if (!item) return;
      const id = item.getAttribute("data-drag-id");
      if (!id) return;
      startTabId = id;
      startX = e.clientX;
      startY = e.clientY;
      dragging = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!startTabId) return;
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (!dragging && dist > 10) dragging = true;
      if (!dragging) return;
      const { targetTabId, zone } = zoneAt(e.clientX, e.clientY);
      // If the pointer is still inside the tab bar (no pane under it), let the intra-bar
      // reorder hook own the gesture — don't churn App state or show the split-drag ghost.
      // Return prev from the setters so React bails out (Object.is equality → no re-render).
      setDragOver(prev => {
        if (!prev && !targetTabId) return prev;
        return { tabId: startTabId!, targetTabId, zone };
      });
      setDragPos(prev => {
        if (!targetTabId && !prev) return prev;
        return { x: e.clientX, y: e.clientY };
      });
    };
    const onUp = (e: PointerEvent) => {
      if (startTabId && dragging) {
        const { targetTabId, zone } = zoneAt(e.clientX, e.clientY);
        if (targetTabId && zone) performDrop(startTabId, targetTabId, zone);
      }
      startTabId = null;
      dragging = false;
      setDragOver(null);
      setDragPos(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [performDrop]);

  // Sidebar only collapses via explicit user action (button in sidebar top, or chevron in TabBar).

  // Current project context: active terminal's project, or selected project on the project view.
  // Null on home (no context → hide + and dropdown).
  const contextProject: ProjectInfo | null = (() => {
    if (activeTabProjectPath) {
      return allProjects.find(p => p.path.toLowerCase() === activeTabProjectPath.toLowerCase())
        || (activeTab?.projectName ? { name: activeTab.projectName, path: activeTabProjectPath, encoded_name: "", session_count: 0, last_active: "" } : null);
    }
    if (selectedProject) return selectedProject;
    return null;
  })();

  const handleNewChatInActive = useCallback((agent?: AgentId) => {
    if (contextProject) handleNewChat(contextProject, agent);
  }, [contextProject, handleNewChat]);

  // The + button in the tab bar: always open a raw shell using the user's default shell,
  // cwd = context project (or home if none).
  const handleNewShellInContext = useCallback((sshHost?: string) => {
    const shell = getShellById(defaultShell);
    handleNewShell(contextProject, defaultShell, shell?.name || "Shell", sshHost);
  }, [contextProject, defaultShell, handleNewShell]);

  // Group-aware tab selection: a tab inside a group requires activating its group AND
  // marking that pane as the focused leaf. Standalone tabs and groups themselves fall
  // through to a plain setActiveTabId. Used by both the tab bar and the search dialog.
  const handleSelectTab = useCallback((id: string) => {
    const tab = tabsRef.current.find(t => t.id === id);
    if (tab?.groupId) {
      setActiveTabId(tab.groupId);
      setActiveLeafByGroup(prev => ({ ...prev, [tab.groupId!]: id }));
    } else {
      setActiveTabId(id);
    }
  }, []);

  // The run button. The new tab is called after the command.
  const handleRunCommand = useCallback((project: ProjectInfo, name: string, command: string) => {
    runProjectCommand(tabsRef.current, project.path, command, {
      show: handleSelectTab,
      start: id => setTabs(prev => prev.map(t => t.id === id ? { ...t, runOnStart: true } : t)),
      create: () => handleNewShell(project, defaultShell, name, undefined, command),
    }).catch(() => {});
  }, [defaultShell, handleNewShell, handleSelectTab]);

  // Clicking a notification goes to its tab, if that is still open.
  useEffect(() => {
    const unlisten = listen<string>("notification-clicked", ({ payload }) => {
      if (tabsRef.current.some(t => t.id === payload)) handleSelectTab(payload);
    });
    return () => { unlisten.then(stop => stop()); };
  }, [handleSelectTab]);

  return (
    <div className={`app-layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {/* Boot splash — full-window, screen-centered, drawn above everything (incl. the sidebar)
          so it isn't offset by the layout while the app loads. */}
      {initialLoading && (
        <div className="app-loading-overlay">
          <div className="spinner" />
          <span>Loading...</span>
        </div>
      )}
      <TabBar onSleep={sleepNow} onStayAwake={(id, on) => change(id, () => ({ staysAwake: on || undefined }))} visibleTabIds={visibleTabIds} onPinTab={(id, pinned) => setTabs(prev => prev.map(t => t.id === id ? { ...t, pinned } : t))} onRenameTab={(id, name, shown) => setTabs(prev => prev.map(t => t.id === id ? nameTab(t, name, shown) : t))} leftovers={<LeftoverButton {...leftovers} />} tabStatus={tabStatus} tabs={tabs} entries={entries} bundles={bundles} bundleActions={bundleActions} onNewTeam={() => setTeamDialog({})} onRenameGroup={(id, name) => setGroups(prev => prev.map(g => g.id === id ? { ...g, name } : g))} closingTabIds={closingTabIds} activeTabId={activeTabId} selectedProject={selectedProject} hoveredProjectPath={hoveredProjectPath} linkedProjectPath={activeTabProjectPath} activeTabProject={contextProject} openSessionIds={new Set(tabs.filter(t => t.sessionId).map(t => t.sessionId!))} projectIcons={projectIcons} pinnedProjects={userProjects} sidebarCollapsed={sidebarCollapsed} defaultShell={defaultShell} installedAgents={installedAgents} updateAvailable={updateInfo.updateAvailable} onExpandSidebar={() => setSidebarCollapsed(false)} onSelectTab={handleSelectTab} onCloseTab={handleCloseTab} onReorderTabs={handleReorderTabs} onNewChat={handleNewChat} onNewChatInActive={handleNewChatInActive} onNewShellInContext={handleNewShellInContext} onOpenSession={handleOpenSession} onNewShell={handleNewShell} onGoHome={handleGoHome} onOpenSettings={() => setActiveTabId("settings")} onToggleSidebar={() => setSidebarCollapsed(c => !c)} onRunCommand={handleRunCommand} onSaveCommands={handleSaveCommands} />
      <div className="app-body">
      <Sidebar projects={userProjects} projectIcons={projectIcons} selectedProject={selectedProject} activeCountByProject={activeCountByProject} sidebarLayout={sidebarLayout} onLayoutChange={persistSidebarLayout} onSelectProject={handleSelectProject} onGoHome={handleGoHome} onRemoveProject={handleRemoveProject} onEditProject={(p) => setEditingProjectPath(p)} onHoverProject={setHoveredProjectPath} onOpenSettings={() => setActiveTabId("settings")} onAddProject={() => setShowProjectPicker(true)} onCollapse={() => setSidebarCollapsed(true)} activeTabId={activeTabId} linkedProjectPath={activeTabProjectPath} showRateLimit={showRateLimitInSidebar} showRateLimitCodex={showRateLimitInSidebarCodex} updateAvailable={updateInfo.updateAvailable} />
      <div className="main-content">
        {/* Settings view — hidden unless activeTabId === 'settings' */}
        <div style={{ display: showSettings ? "flex" : "none", flex: 1, overflow: "hidden" }}>
          <SettingsView working={busy.map(tabName)} defaultAgent={defaultAgent} onSetDefaultAgent={persistDefaultAgent} gitLazyPolling={gitLazyPolling} onSetGitLazyPolling={persistGitLazyPolling} gitChangesTree={gitChangesTree} onSetGitChangesTree={persistGitChangesTree} fileExplorerOnStart={fileExplorerOnStart} onSetFileExplorerOnStart={persistFileExplorerOnStart} contextTreeEnabled={contextTreeEnabled} onSetContextTreeEnabled={persistContextTreeEnabled} terminalBgColor={terminalBgColor} onSetTerminalBgColor={persistTerminalBgColor} defaultTerminalFontSize={defaultTerminalFontSize} onSetDefaultTerminalFontSize={persistDefaultTerminalFontSize} notifications={notifications} onSetNotifications={persistNotifications} checkRemote={checkRemote} onSetCheckRemote={persistCheckRemote} leftoverMode={leftoverMode} onSetLeftoverMode={persistLeftoverMode} alwaysOnTop={alwaysOnTop} onSetAlwaysOnTop={persistAlwaysOnTop} defaultShell={defaultShell} onSetDefaultShell={persistDefaultShell} fullscreenRendering={fullscreenRendering} onSetFullscreenRendering={persistFullscreenRendering} forceSyncOutput={forceSyncOutput} onSetForceSyncOutput={persistForceSyncOutput} webglRendering={webglRendering} onSetWebglRendering={persistWebglRendering} terminalFontWeight={terminalFontWeight} onSetTerminalFontWeight={persistTerminalFontWeight} eagerInitTabs={eagerInitTabs} onSetEagerInitTabs={persistEagerInitTabs} showRateLimitInSidebar={showRateLimitInSidebar} onSetShowRateLimitInSidebar={persistShowRateLimitInSidebar} showSessionRowMetrics={showSessionRowMetrics} onSetShowSessionRowMetrics={persistShowSessionRowMetrics} showSessionRowMetricsCodex={showSessionRowMetricsCodex} onSetShowSessionRowMetricsCodex={persistShowSessionRowMetricsCodex} showSessionRowMetricsOpencode={showSessionRowMetricsOpencode} onSetShowSessionRowMetricsOpencode={persistShowSessionRowMetricsOpencode} showRateLimitInSidebarCodex={showRateLimitInSidebarCodex} onSetShowRateLimitInSidebarCodex={persistShowRateLimitInSidebarCodex} showTerminalHeaderStats={showTerminalHeaderStats} onSetShowTerminalHeaderStats={persistShowTerminalHeaderStats} showProjectStatsChart={showProjectStatsChart} onSetShowProjectStatsChart={persistShowProjectStatsChart} onSetShortcuts={persistShortcuts} keepAwake={keepAwake} onSetKeepAwake={persistKeepAwake} askBeforeClosing={askBeforeClosing} onSetAskBeforeClosing={persistAskBeforeClosing} idleSleep={idleSleep} onSetIdleSleep={persistIdleSleep} showAgentFiles={showAgentFiles} onSetShowAgentFiles={persistShowAgentFiles} taskbarBadge={taskbarBadge} onSetTaskbarBadge={persistTaskbarBadge} updateInfo={updateInfo} />
        </div>
        {/* Home view — hidden when a terminal tab is active */}
        <div style={{ display: showHome ? "flex" : "none", flex: 1, overflow: "hidden" }}>
          <HomeView contextTreeEnabled={contextTreeEnabled} showSessionRowMetrics={showSessionRowMetrics} showSessionRowMetricsCodex={showSessionRowMetricsCodex} showSessionRowMetricsOpencode={showSessionRowMetricsOpencode} showProjectStatsChart={showProjectStatsChart} projects={userProjects} allProjects={allProjects} activeCountByProject={activeCountByProject} selectedProject={selectedProject} projectIcons={projectIcons} recentSessions={recentSessions} projectSessions={projectSessions} openSessionIds={new Set(tabs.filter(t => t.sessionId).map(t => t.sessionId!))} sessionGroupName={(() => {
            const map: Record<string, string> = {};
            for (const t of tabs) {
              if (t.sessionId && t.groupId) {
                const g = groups.find(gr => gr.id === t.groupId);
                if (g) map[t.sessionId] = g.name;
              }
            }
            return map;
          })()} loading={initialLoading} sessionsLoading={sessionsLoading} projectStatsView={projectStatsView} onChangeProjectStatsView={persistProjectStatsView} onOpenSession={handleOpenSession} onOpenSessionBackground={handleOpenSessionBackground} onSelectProject={handleSelectProject} onNewChat={handleNewChat} onAddProject={() => setShowProjectPicker(true)} onRemoveProject={handleRemoveProject} onEditProject={(p) => setEditingProjectPath(p)} onSaveFolders={handleSaveFolders} />
        </div>
        {/* Work area — shows the active entry (either a single tab or a group's split layout).
            Terminal DOM hosts (created imperatively below) are physically reparented into
            the relevant slots on each layout change; the TerminalTab React instance stays
            alive throughout, so its xterm + PTY are never re-spawned. */}
        <div ref={workAreaRef} className="work-area" style={{ display: showSettings || showHome ? "none" : "flex", flex: 1, overflow: "hidden", position: "relative" }}>
          {/* Standalone tabs render a bare slot (no React-level TerminalTab here). */}
          {tabs.filter(t => !t.groupId).map(tab => (
            <div key={tab.id} data-group-leaf={tab.id} className="work-pane" style={{ display: tab.id === activeTabId ? "flex" : "none" }}>
              <TerminalSlot tabId={tab.id} />
            </div>
          ))}
          {flow && flow === team?.id && leaderOf(tabs, flow) && (
            <TeamFlow name={team.name} messages={teamWork.messages[flow] ?? NO_MESSAGES} leader={leaderOf(tabs, flow)!} members={membersOf(tabs, flow, projectIcons).map(m => m.tab)} projectIcons={projectIcons} tabStatus={tabStatus} reporting={reporting}
              onOpen={id => { setFlow(null); handleSelectTab(id); }} onClose={() => setFlow(null)} />
          )}
          {/* Group panes — the GroupView also renders slot divs for its leaves. */}
          {groups.map(g => {
            const isActive = g.id === activeTabId;
            const activeLeafId = activeLeafByGroup[g.id] || collectLeafIds(g.layout)[0] || null;
            return (
              <div key={g.id} className="work-pane" style={{ display: isActive ? "flex" : "none" }}>
                <GroupView
                  layout={g.layout}
                  activeLeafId={activeLeafId}
                  onFocusLeaf={(tabId) => setActiveLeafByGroup(prev => ({ ...prev, [g.id]: tabId }))}
                  onClosePane={handleClosePane}
                  onRatioChange={(path, ratio) => updateGroupRatio(g.id, path, ratio)}
                />
              </div>
            );
          })}
          {dragOver && dragOver.targetTabId && dragOver.zone && (
            <DropZoneOverlay targetTabId={dragOver.targetTabId} zone={dragOver.zone} />
          )}
        </div>

        {/* Floating drag ghost — a small pill with the dragged tab's label that follows the
            cursor while the user is dragging a tab into the work area. */}
        {dragOver && dragPos && (() => {
          const t = tabs.find(x => x.id === dragOver.tabId);
          if (!t) return null;
          const label = t.title || t.projectName || "Tab";
          return (
            <div className="tab-drag-ghost" style={{ top: dragPos.y + 12, left: dragPos.x + 14 }}>
              <span className="tab-drag-ghost-dot" />
              <span className="tab-drag-ghost-label">{label}</span>
              {t.projectName && <span className="tab-drag-ghost-sub">{t.projectName}</span>}
            </div>
          );
        })()}

        {/* Hidden parking area for terminal hosts that currently have no visible slot
            (inactive tabs, groups in the background). Keeps the React tree stable. */}
        <div ref={parkingRef} data-terminal-parking style={{ display: "none" }} aria-hidden />

        {/* Portal each TerminalTab into its stable DOM host. Because the host is a plain
            DOM node (not managed by React's child reconciliation for the work area),
            we can move it into whichever slot corresponds to its current layout
            position without triggering an unmount — the xterm and PTY keep running. */}
        {tabs.map(tab => {
          const host = ensureHost(tab.id);
          // Look up the encoded claude-projects dir name for this tab's project so the
          // TerminalTab can pull cost/context stats. Empty string when the project hasn't
          // been seen by claude yet — TerminalTab handles that by hiding the stats strip.
          const encodedName = tab.projectPath
            ? (allProjects.find(p => p.path.toLowerCase() === tab.projectPath!.toLowerCase())?.encoded_name || "")
            : "";
          // The third arg is the portal's key — without it, this array reconciles by index,
          // so reordering tabs shuffles which host each portal targets and React remounts
          // the subtree (which kills the PTY in TerminalTab's cleanup). Keying by tab.id
          // makes a reorder a pure move — the TerminalTab instance, xterm, and PTY survive.
          return createPortal(
            <TerminalTab tab={tab} background={tab.projectPath ? projectIcons[tab.projectPath.toLowerCase()]?.background : undefined} isActive={tab.id === activeTabId || (!!tab.groupId && tab.groupId === activeTabId && activeLeafByGroup[tab.groupId] === tab.id)} gitLazyPolling={gitLazyPolling} gitChangesTree={gitChangesTree} fileExplorerOnStart={fileExplorerOnStart} terminalBgColor={terminalBgColor} defaultFontSize={defaultTerminalFontSize} defaultShellId={defaultShell} fullscreenRendering={fullscreenRendering} forceSyncOutput={forceSyncOutput} showAgentFiles={showAgentFiles} webglRendering={webglRendering} terminalFontWeight={terminalFontWeight} eagerInit={eagerInitTabs || !!tab.startNow} theme={theme} projectEncodedName={encodedName} showTerminalHeaderStats={showTerminalHeaderStats} onBranchSwitch={handleSwitchTabToBranch} onAttention={markAttention} onProgramStatus={reportStatus} onOutput={reportOutput} onWake={wake} waiting={tabStatus[tab.id] === "waiting"} />,
            host,
            tab.id,
          );
        })}
      </div>
      {team?.team?.hidden && !showSettings && !showHome && <TeamStrip team={team} statuses={tabs.filter(t => t.bundleId === team.id).map(t => tabStatus[t.id])} onShow={() => bundleActions.setTeam(team.id, { ...team.team, hidden: false })} />}
      {team && !team.team?.hidden && !showSettings && !showHome && (
        <TeamPanel key={team.id} team={team} members={leaderOf(tabs, team.id) ? [leaderOf(tabs, team.id)!, ...membersOf(tabs, team.id, projectIcons).map(m => m.tab)] : membersOf(tabs, team.id, projectIcons).map(m => m.tab)} tabStatus={tabStatus} reporting={reporting} projectIcons={projectIcons} activeTabId={teamAt!.id} leader={leaderOf(tabs, team.id)} teamWork={teamWork}
          onOpen={handleSelectTab} onRenew={renewChat} onHandover={() => setHandoverOf(team.id)} onEndHandover={done => endHandover(team.id, done)} onNotes={async () => { const leader = leaderOf(tabs, team.id), notes = teamWork.work[team.id]?.notes; return !!leader && !!notes && openNotes(leader, notes); }} flowShown={flow === team.id} onFlow={() => setFlow(f => f === team.id ? null : team.id)} onReorder={ids => setTabs(prev => inOrder(prev, ids))} onAdd={() => setTeamDialog({ id: team.id })} onHide={() => bundleActions.setTeam(team.id, { ...team.team, hidden: true })} />
      )}
      </div>
      {handoverOf && leaderOf(tabs, handoverOf) && (
        <HandoverDialog leader={leaderOf(tabs, handoverOf)!} tabs={tabs} members={membersOf(tabs, handoverOf, projectIcons).map(({ tab, handle }) => ({ tab, name: projectIcons[(tab.projectPath ?? "").toLowerCase()]?.customName || tab.projectName || handle }))}
          onDone={(words, sources) => beginHandover(handoverOf, words, sources)} onCancel={() => setHandoverOf(null)} />
      )}
      {teamDialog && (() => {
        const to = bundles.find(b => b.id === teamDialog.id);
        return <TeamDialog projects={userProjects} projectIcons={projectIcons} tabs={tabs} agents={AGENT_IDS.filter(a => installedAgents[a])} defaultAgent={defaultAgent}
          team={to && { name: to.name, paths: tabs.filter(t => t.bundleId === to.id && t.shellMode !== "raw" && t !== leaderOf(tabs, to.id)).flatMap(t => t.projectPath || []), led: !!leaderOf(tabs, to.id) }} onCancel={() => setTeamDialog(null)}
          onDone={(name, picked, leader) => { setTeamDialog(null); joinTeam(picked, name, to?.id, leader); }} />;
      })()}
      {showProjectPicker && <ProjectPicker allProjects={allProjects} savedPaths={savedPaths} onToggle={handleToggleProject} onBrowse={() => { handleBrowseFolder(); setShowProjectPicker(false); }} onClose={() => setShowProjectPicker(false)} onRefresh={async () => { try { setAllProjects(await invoke<ProjectInfo[]>("list_claude_projects")); } catch (_) {} }} />}
      {agentPickerProject && <AgentPickerDialog project={agentPickerProject} agents={AGENT_IDS.filter(a => installedAgents[a])} onPick={(agent) => { const p = agentPickerProject; setAgentPickerProject(null); handleNewChat(p, agent); }} onClose={() => setAgentPickerProject(null)} onOpenSettings={() => { setAgentPickerProject(null); setActiveTabId("settings"); }} />}
      {editingProjectPath && (() => {
        const proj = allProjects.find(p => p.path.toLowerCase() === editingProjectPath.toLowerCase()) || userProjects.find(p => p.path.toLowerCase() === editingProjectPath.toLowerCase());
        if (!proj) { setEditingProjectPath(null); return null; }
        const settings = projectIcons[editingProjectPath.toLowerCase()] || {};
        return <ProjectEditorDialog project={proj} settings={settings} onSave={(s) => handleSaveProjectSettings(editingProjectPath, s)} onClose={() => setEditingProjectPath(null)} />;
      })()}
      <div className="notices">
        <LeftoverQuestion {...leftovers} />
        {agentLook.notice}
        {visibleNews(remote.news, remote.declined, tabs.filter(t => tabStatus[t.id] === "working" && t.projectPath).map(t => t.projectPath!))
          .map(n => <RemoteNotice key={n.repo + n.commit} news={n} onLater={() => remote.decline(n)} />)}
      </div>
      <TabSwitcher entries={entries} tabs={tabs} activeTabId={activeTabId} tabStatus={tabStatus} projectIcons={projectIcons} onSelect={handleSelectTab} />
      {discardQuestion}
      {sleepQuestion}
      {/* Like the other questions, so the newest is on top: it has the keys. */}
      {closing.question && createPortal(<ConfirmDialog {...closing.question} confirm="Close anyway" cancel="Keep open" danger onConfirm={closing.confirm} onCancel={closing.cancel} />, document.body)}
      {updateDialogOpen && <UpdateDialog info={updateInfo} working={busy.map(tabName)} onDismiss={dismissUpdateDialog} />}
    </div>
  );
}
