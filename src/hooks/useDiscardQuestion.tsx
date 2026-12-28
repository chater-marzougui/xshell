import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { unsavedQuestion } from "../lib/closing";

// Runs `discard` at once when there is nothing to lose, else only after the user said so.
export function useDiscardQuestion() {
  const [asked, ask] = useState<{ paths: string[]; discard: () => void } | null>(null);
  const beforeDiscarding = useCallback((paths: string[], discard: () => void) => { if (paths.length) ask({ paths, discard }); else discard(); }, []);
  const question = asked && createPortal(
    <ConfirmDialog {...unsavedQuestion(asked.paths)} confirm="Discard" cancel="Keep editing" danger
      onConfirm={() => { ask(null); asked.discard(); }} onCancel={() => ask(null)} />, document.body);
  return { beforeDiscarding, question };
}
