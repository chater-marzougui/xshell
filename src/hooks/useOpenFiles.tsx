import { useCallback, useRef, useState } from "react";
import { moveDraft, setDraft, unsaved } from "../lib/drafts";
import { fileKey, NO_FILES, renameFile, type OpenFiles } from "../lib/openFiles";
import { useDiscardQuestion } from "./useDiscardQuestion";

// The files open beside a terminal. Every change goes through here, so a file with unsaved text
// is never closed, replaced or renamed away without a question.
export function useOpenFiles(tab: string) {
  const [openFiles, setOpenFiles] = useState(NO_FILES);
  const latest = useRef(openFiles);
  const { beforeDiscarding, question } = useDiscardQuestion();

  const changeFiles = useCallback((update: (prev: OpenFiles) => OpenFiles) => {
    const left = () => {
      const next = update(latest.current);
      const open = new Set(next.files.map(fileKey));
      return { next, closed: latest.current.files.map(fileKey).filter(key => !open.has(key)) };
    };
    const { closed } = left();
    beforeDiscarding(unsaved(tab).map(u => u.path).filter(path => closed.includes(path)), () => {
      const { next, closed } = left();
      for (const key of closed) setDraft(tab, key, null);
      latest.current = next;
      setOpenFiles(next);
    });
  }, [tab, beforeDiscarding]);

  const renameOpenFile = useCallback((from: string, to: string) => {
    moveDraft(tab, from, to);
    changeFiles(s => renameFile(s, from, to));
  }, [tab, changeFiles]);

  return { openFiles, changeFiles, renameOpenFile, question };
}
