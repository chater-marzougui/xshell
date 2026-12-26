export type DiffMode = "staged" | "unstaged" | "untracked";

export type DiffRow = { kind: "hunk" | "add" | "del" | "ctx" | "note"; text: string; oldNo: number | null; newNo: number | null; section?: string; hunkNo?: number };

export function parseDiff(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldNo = 0, newNo = 0, hunkNo = 0;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith("@@")) {
      // @@ -oldStart,oldCount +newStart,newCount @@ optional-section-heading
      const m = /@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/.exec(raw);
      let label = raw, section = "";
      if (m) {
        oldNo = parseInt(m[1], 10); newNo = parseInt(m[3], 10);
        const count = m[4] ? parseInt(m[4], 10) : 1;
        label = `Lines ${newNo}–${count > 0 ? newNo + count - 1 : newNo}`;
        section = (m[5] || "").trim();
      }
      hunkNo++;
      rows.push({ kind: "hunk", text: label, section, hunkNo, oldNo: null, newNo: null });
      continue;
    }
    if (raw.startsWith("Binary files") || raw.startsWith("GIT binary patch")) { rows.push({ kind: "note", text: "Binary file — no text diff", oldNo: null, newNo: null }); continue; }
    // Everything before the first hunk is the file header, which the view already shows.
    if (hunkNo === 0) continue;
    if (raw.startsWith("\\")) { rows.push({ kind: "note", text: raw.replace(/^\\ /, ""), oldNo: null, newNo: null }); continue; }
    if (raw === "") continue; // trailing blank from the split
    if (raw.startsWith("+")) { rows.push({ kind: "add", text: raw.slice(1), oldNo: null, newNo: newNo++ }); continue; }
    if (raw.startsWith("-")) { rows.push({ kind: "del", text: raw.slice(1), oldNo: oldNo++, newNo: null }); continue; }
    rows.push({ kind: "ctx", text: raw.startsWith(" ") ? raw.slice(1) : raw, oldNo: oldNo++, newNo: newNo++ });
  }
  return rows;
}

// One patch per hunk, each a complete input for `git apply`.
export function hunkPatches(diff: string): string[] {
  const starts = [...diff.matchAll(/^@@ /gm)].map(m => m.index);
  const header = diff.slice(0, starts[0]);
  return starts.map((at, i) => header + diff.slice(at, starts[i + 1]));
}
