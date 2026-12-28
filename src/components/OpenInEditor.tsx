import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { editorEntries, openInEditor, useEditors } from "../lib/editors";

// The "Open in …" entries of a right-click menu. The menu stays open to show a failure.
export function EditorMenuItems({ path, onDone }: { path: string; onDone: () => void }) {
  const editors = useEditors();
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // The menu may be gone, or be another file's, by the time the editor answers.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  // The message makes the menu taller than the room left for it.
  useLayoutEffect(() => {
    const menu = errorRef.current?.closest<HTMLElement>(".file-ctx-menu");
    if (!menu) return;
    const { bottom, height } = menu.getBoundingClientRect();
    if (bottom > window.innerHeight) menu.style.top = `${window.innerHeight - height - 4}px`;
  }, [error]);
  return (
    <>
      {editorEntries(editors).map(e => (
        <button key={e.id} className="file-ctx-item" onClick={() => openInEditor(e.id, path).then(() => { if (here.current) onDone(); }, x => setError(String(x)))}><ExternalLink size={13} /><span>{e.label}</span></button>
      ))}
      {error && <div ref={errorRef} className="file-ctx-confirm editor-error" role="alert">{error}</div>}
    </>
  );
}

// The file viewer's button: the first installed editor.
export function EditorButton({ path, line }: { path: string; line: () => number | undefined }) {
  const [first] = useEditors();
  const [error, setError] = useState<string | null>(null);
  if (!first) return null;
  const label = `Open in ${first.name}`;
  return (
    <>
      {error && <span className="editor-error file-bar-error" role="alert" title={error}>{error}</span>}
      {/* Pressing must not drop the selection that says which line. */}
      <button onMouseDown={e => e.preventDefault()} onClick={() => { setError(null); openInEditor(first.id, path, line()).catch(x => setError(String(x))); }} title={label} aria-label={label}><ExternalLink size={13} /></button>
    </>
  );
}
