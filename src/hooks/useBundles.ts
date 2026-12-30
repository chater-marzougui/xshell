import { useEffect, useMemo, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { colorAfter, nextColor, putIn, used, withLeader, type Bundle } from "../lib/bundles";
import type { Tab } from "../types";

const store = () => load("settings.json", { defaults: {}, autoSave: true });

export interface BundleActions {
  create: (entryId: string) => string; // returns the new bundle's id
  put: (entryId: string, bundleId: string | undefined) => void;
  rename: (id: string, name: string) => void;
  recolor: (id: string) => void;
  fold: (id: string) => void; // or unfold
  remove: (id: string) => void; // its tabs stay
  setTeam: (id: string, team: Bundle["team"]) => void; // undefined: a plain bundle again
  setLeader: (id: string, tabId: string | undefined) => void; // makes it a team if it is none
  createTeam: (name: string, change: (tabs: Tab[], id: string) => Tab[]) => void;
}

// The bundles of the tab bar, kept between starts. `ready`: the tabs of the last time are back.
export function useBundles(tabs: Tab[], setTabs: (update: (prev: Tab[]) => Tab[]) => void, ready: boolean): [Bundle[], BundleActions] {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    store().then(s => s.get<Bundle[]>("tab_bundles")).then(saved => { if (Array.isArray(saved)) setBundles(saved); }).catch(() => {}).finally(() => setLoaded(true));
  }, []);
  useEffect(() => { if (ready && loaded) setBundles(prev => used(prev, tabs)); }, [tabs, ready, loaded]);
  useEffect(() => { if (ready && loaded) store().then(s => s.set("tab_bundles", bundles)).catch(() => {}); }, [bundles, ready, loaded]);

  const actions = useMemo<BundleActions>(() => {
    const change = (id: string, more: (b: Bundle) => Partial<Bundle>) => setBundles(prev => prev.map(b => b.id === id ? { ...b, ...more(b) } : b));
    return {
      create: entryId => {
        const id = crypto.randomUUID();
        setBundles(prev => [...prev, { id, name: "New group", color: nextColor(prev) }]);
        setTabs(prev => putIn(prev, entryId, id));
        return id;
      },
      put: (entryId, bundleId) => setTabs(prev => putIn(prev, entryId, bundleId)),
      rename: (id, name) => change(id, () => ({ name })),
      recolor: id => change(id, b => ({ color: colorAfter(b.color) })),
      fold: id => change(id, b => ({ folded: !b.folded })),
      setLeader: (id, tabId) => {
        if (tabId) change(id, b => ({ team: b.team ?? {} }));
        setTabs(prev => withLeader(prev, id, tabId));
      },
      setTeam: (id, team) => change(id, () => ({ team })),
      createTeam: (name, update) => {
        const id = crypto.randomUUID();
        setBundles(prev => [...prev, { id, name, color: nextColor(prev), team: {} }]);
        setTabs(prev => update(prev, id));
      },
      remove: id => setTabs(prev => prev.map(t => t.bundleId === id ? { ...t, bundleId: undefined } : t)),
    };
  }, [setTabs]);
  return [bundles, actions];
}
