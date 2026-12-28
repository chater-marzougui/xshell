import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";

// Asks before switching branch with changes in the tree. On the page: window.confirm blocks it.
export function useBranchQuestion(onSwitch: (branch: string) => void, onAnswered: () => void) {
  const [branch, ask] = useState<string | null>(null);
  const answer = (yes: boolean) => {
    ask(null);
    onAnswered();
    if (yes) onSwitch(branch!);
  };
  const question = branch !== null && createPortal(
    <ConfirmDialog title={`Switch to "${branch}"?`} lines={["You have uncommitted changes.", "Git will refuse if the switch would overwrite any of them."]}
      confirm="Switch" onConfirm={() => answer(true)} onCancel={() => answer(false)} />, document.body);
  return { ask, question };
}
