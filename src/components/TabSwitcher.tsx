import { useEffect, useRef, useState } from "react";
import { Layers } from "lucide-react";
import { collectLeafIds } from "../layout";
import { takeKeys } from "../lib/modalKeys";
import { chordOf, isRecording, SHORTCUTS, shortcutLabel } from "../lib/shortcuts";
import { groupStatus, type TabStatus } from "../lib/tabStatus";
import type { ProjectSettings, Tab } from "../types";
import { StatusDot, tabLook, type TabBarEntry } from "./TabBar";

interface Props {
  entries: TabBarEntry[];
  tabs: Tab[];
  activeTabId: string;
  tabStatus: Record<string, TabStatus>;
  projectIcons: Record<string, ProjectSettings>;
  onSelect: (id: string) => void;
}

const KEY_OF: Record<string, string> = { Ctrl: "Control", Alt: "Alt", Cmd: "Meta" };
const noShift = (chord: string) => chord.replace("Shift+", "");

// Ctrl+Tab (unless changed) goes through the tabs in the order of the tab bar: hold the modifiers and
// let go on the tab to open.
export function TabSwitcher(props: Props) {
  const { entries, tabs, activeTabId, tabStatus, projectIcons, onSelect } = props;
  // The order is taken once, when the list opens.
  const [open, setOpen] = useState<{ order: string[]; selected: string } | null>(null);
  const [visible, setVisible] = useState(false);
  const selectedRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const propsRef = useRef(props);
  propsRef.current = props;
  const release = useRef<(() => void) | null>(null);
  const update = (next: typeof open) => {
    openRef.current = next;
    setOpen(next);
    if (next) return;
    setVisible(false);
    release.current?.();
    release.current = null;
  };
  const present = (order: string[]) => order.filter(id => propsRef.current.entries.some(e => e.id === id));
  // The selected tab may have closed meanwhile: the one after it takes its place.
  const selectedOf = ({ order, selected }: { order: string[]; selected: string }) => {
    const ids = present(order);
    return ids.find(id => order.indexOf(id) >= order.indexOf(selected)) ?? ids[ids.length - 1];
  };
  const commit = (id: string | undefined) => {
    update(null);
    if (id) propsRef.current.onSelect(id);
  };

  useEffect(() => {
    const take = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); };
    // Which way a chord goes through the list.
    const turn = (e: KeyboardEvent) => {
      const keys = shortcutLabel("recentTab");
      const chord = chordOf(e);
      const forward = chord !== null && chord === keys;
      const back = !forward && chord !== null && keys !== "" && noShift(chord) === noShift(keys);
      return { keys, chord, forward, back };
    };
    const onList = (e: KeyboardEvent) => {
      take(e);
      const list = openRef.current!;
      if (e.key === "Escape") return update(null);
      const { forward, back } = turn(e);
      if (!forward && !back) return;
      const ids = present(list.order);
      const i = ids.indexOf(selectedOf(list));
      update({ ...list, selected: ids[(i + (forward ? 1 : ids.length - 1)) % ids.length] });
    };
    const onDown = (e: KeyboardEvent) => {
      if (isRecording()) return;
      const { keys, chord, forward, back } = turn(e);
      // Shift added to the keys opens from the other end, unless another shortcut has that chord.
      const reverse = back && chord!.includes("Shift+") && !keys.includes("Shift+") && !SHORTCUTS.some(s => shortcutLabel(s.id) === chord);
      if (!forward && !reverse) return;
      take(e);
      const { entries, activeTabId } = propsRef.current;
      const order = entries.map(e => e.id);
      const at = order.indexOf(activeTabId); // -1 on Home and in Settings
      const selected = reverse ? order[at > 0 ? at - 1 : order.length - 1] : order[(at + 1) % order.length];
      if (!selected || selected === activeTabId) return;
      // With nothing to hold down there is nothing to let go of.
      if (!keys.split("+").slice(0, -1).some(m => KEY_OF[m])) { if (!e.repeat) commit(selected); return; }
      update({ order, selected });
      release.current = takeKeys(onList);
    };
    const onUp = (e: KeyboardEvent) => {
      const list = openRef.current;
      if (list && shortcutLabel("recentTab").split("+").slice(0, -1).some(m => KEY_OF[m] === e.key)) commit(selectedOf(list));
    };
    const onBlur = () => update(null);
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    window.addEventListener("blur", onBlur);
    return () => { release.current?.(); window.removeEventListener("keydown", onDown, true); window.removeEventListener("keyup", onUp, true); window.removeEventListener("blur", onBlur); };
  }, []);

  // A quick press must not flash the list.
  const isOpen = open !== null;
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => setVisible(true), 120);
    return () => clearTimeout(timer);
  }, [isOpen]);
  useEffect(() => { selectedRef.current?.scrollIntoView({ block: "nearest" }); }, [open?.selected, visible]);

  const lookOf = (id: string) => {
    const entry = entries.find(e => e.id === id)!;
    if (entry.kind === "tab") return { ...tabLook(tabs.find(t => t.id === id) ?? entry.tab, projectIcons), status: tabStatus[id] };
    const panes = collectLeafIds(entry.group.layout);
    return { icon: <Layers size={14} />, title: entry.group.name, subtitle: `${panes.length} panes`, status: groupStatus(panes.map(p => tabStatus[p])) };
  };
  const shown = open && visible ? { ids: present(open.order), current: selectedOf(open) } : null;
  const said = shown?.current ? lookOf(shown.current) : null;
  return (
    <>
      {/* The focus stays in the terminal, so the selection has to be read out. It must exist before it has text. */}
      <div className="sr-only" aria-live="polite">{said && [said.title, said.subtitle].filter(Boolean).join(", ")}</div>
      {shown && (
        // Keeps the focus in the terminal.
        <div className="tsw-overlay" onMouseDown={e => e.preventDefault()} onClick={() => update(null)}>
          <div className="ts-dialog" role="listbox" aria-label="Open tabs" onClick={e => e.stopPropagation()}>
            <div className="ts-list">
              {shown.ids.map(id => {
                const { icon, title, subtitle, status } = lookOf(id);
                const selected = id === shown.current;
                return (
                  <div key={id} ref={selected ? selectedRef : undefined} className={`ts-row ${selected ? "highlighted" : ""}`} role="option" aria-selected={selected} onClick={() => commit(id)}>
                    <span className="tsw-icon">{icon}</span>
                    <div className="ts-row-text">
                      <div className="ts-row-title">{title}</div>
                      {subtitle && <div className="ts-row-sub">{subtitle}</div>}
                    </div>
                    <StatusDot status={status} of={id} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
