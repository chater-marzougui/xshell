// The list or question on top has the keyboard: no other shortcut acts and nothing is typed behind it.
type Take = (e: KeyboardEvent) => void;
const takers: Take[] = [];

// Listening from the start puts this ahead of every listener a component adds later.
if (typeof window !== "undefined") window.addEventListener("keydown", e => {
  const top = takers[takers.length - 1];
  if (!top) return;
  e.stopImmediatePropagation();
  top(e);
}, true);

// Returns how to give the keyboard back.
export function takeKeys(take: Take): () => void {
  takers.push(take);
  return () => { const i = takers.indexOf(take); if (i >= 0) takers.splice(i, 1); };
}
