import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";

// Asks before switching branch with changes in the tree. The answer is for the folder it was asked for,
// also when another repository was picked meanwhile. On the page: window.confirm blocks it.
export function useBranchQuestion(onSwitch: (branch: string, folder: string) => void, onAnswered: () => void) {
  const [asked, setAsked] = useState<{ branch: string; folder: string } | null>(null);
  const ask = (branch: string, folder: string) => setAsked({ branch, folder });
  const answer = (yes: boolean) => {
    setAsked(null);
    onAnswered();
    if (yes) onSwitch(asked!.branch, asked!.folder);
  };
  const question = asked !== null && createPortal(
    <ConfirmDialog title={`Switch to "${asked.branch}"?`} lines={["You have uncommitted changes.", "Git will refuse if the switch would overwrite any of them."]}
      confirm="Switch" onConfirm={() => answer(true)} onCancel={() => answer(false)} />, document.body);
  return { ask, question };
}
