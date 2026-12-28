interface Props {
  dirty: boolean;
  // What another program did to the file since the text was read.
  state: "ok" | "changed" | "deleted";
  // The line ending a mixed file gets, until the first save.
  mixed?: "lf" | "crlf" | null;
  error?: string | null;
  saving?: boolean;
  onSave(): void;
  onDone?(): void; // absent when the editor is closed already
  onKeepMine(): void;
  onUseNew(): void;
}

// The bar above the editor.
export function EditBar({ dirty, state, mixed, error, saving = false, onSave, onDone, onKeepMine, onUseNew }: Props) {
  // A changed file needs an answer first: saving over it would only be refused.
  const canSave = !saving && (state === "deleted" || (dirty && state === "ok"));
  return (
    // Pressing a button must not take the focus from the editor.
    <div className="edit-bar" onMouseDown={e => { if ((e.target as HTMLElement).closest("button")) e.preventDefault(); }}>
      {/* Always there, so a screen reader hears each notice that appears in it. */}
      <div className="edit-bar-notices" role="status">
        {state === "changed" && <div>This file was changed by another program.</div>}
        {state === "deleted" && <div>This file was deleted. Save creates it again.</div>}
        {mixed && state !== "deleted" && <div>This file mixes line endings. Save makes them all {mixed.toUpperCase()}.</div>}
      </div>
      {error && <div className="edit-bar-error editor-error" role="alert">{error}</div>}
      {state === "changed" && (
        <>
          <button className="diff-action" disabled={saving} onClick={onKeepMine}>Keep my version</button>
          <button className="diff-action" disabled={saving} onClick={onUseNew}>Use the new version</button>
        </>
      )}
      <button className="diff-action" disabled={!canSave} onClick={onSave}>{saving ? "Saving…" : "Save"}</button>
      {onDone && <button className="diff-action" onClick={onDone}>Done</button>}
    </div>
  );
}
