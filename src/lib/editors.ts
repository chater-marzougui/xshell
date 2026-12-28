// "Open in editor": the installed editors, and what is opened.

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { GitFile } from "../types";

export type Editor = { id: string; name: string };

let loaded: Promise<Editor[]> | undefined;
export const loadEditors = () => (loaded ??= invoke<Editor[]>("list_editors").catch(() => []));

export function useEditors(): Editor[] {
  const [editors, setEditors] = useState<Editor[]>([]);
  useEffect(() => { loadEditors().then(setEditors); }, []);
  return editors;
}

export const editorEntries = (editors: Editor[]) => editors.map(e => ({ id: e.id, label: `Open in ${e.name}` }));

export const openInEditor = (editor: string, path: string, line?: number) => invoke<void>("open_in_editor", { editor, path, line: line ?? null });

// Git names files from the repository, with forward slashes.
export const joinRepo = (repo: string, path: string) => `${repo}/${path}`.replace(/\//g, repo.includes("\\") ? "\\" : "/");

// Whether git's status says the file is gone from disk. UD is a conflict that keeps our file.
export const isDeleted = ({ staged, unstaged }: GitFile) => (unstaged === "D" && staged !== "U") || (staged === "D" && unstaged === " ");

// Off-screen chunks are not laid out, so find the chunk first and only measure its lines.
export function firstVisibleLine(root: HTMLElement | null): number | undefined {
  const view = root?.querySelector(".code-view");
  if (!view) return;
  const top = view.getBoundingClientRect().top + 2;
  const inSight = (e: Element) => e.getBoundingClientRect().bottom > top;
  const chunk = [...view.querySelectorAll(".code-chunk")].find(inSight);
  const line = chunk && [...chunk.querySelectorAll<HTMLElement>(".code-line")].find(inSight);
  return line ? Number(line.dataset.n) : undefined;
}
