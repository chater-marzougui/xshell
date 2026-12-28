// Mermaid has one configuration for the whole app, and drawings and sketches need different ones.
// Whoever uses it takes a turn, and leaves the configuration as it was.

let turns: Promise<unknown> = Promise.resolve();

export function inMermaidTurn<T>(task: () => Promise<T>): Promise<T> {
  const result = turns.then(task);
  turns = result.catch(() => {});
  return result;
}

// Boxes are measured at this size and labels drawn at 4/5 of it: the handwriting font is wider.
const SKETCH = { themeVariables: { fontSize: "25px" } };

// Mermaid as Excalidraw elements. The converter sets Mermaid up only when its own options change.
export function sketchFromMermaid(text: string) {
  return inMermaidTurn(async () => {
    const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
    return parseMermaidToExcalidraw(text, SKETCH);
  });
}
