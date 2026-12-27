import type { Shape } from "./sketch";

// Excalidraw's short form of an element: https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/excalidraw-element-skeleton
export type Skeleton = Record<string, unknown> & { type: string };
export type Drawing = { mermaid: string } | { skeletons: Skeleton[] } | { scene: { elements: unknown[]; files?: Record<string, unknown> } };

const SHAPES = new Set(["rectangle", "ellipse", "diamond", "arrow", "line", "text", "frame"]);

function isSkeleton(e: unknown): e is Skeleton {
  if (typeof e !== "object" || e === null) return false;
  const { type, text } = e as { type?: unknown; text?: unknown };
  return typeof type === "string" && SHAPES.has(type) && (type !== "text" || typeof text === "string");
}

// What an agent wrote. Throws with a reason the user can pass on.
export function parseDrawing(kind: string, content: string): Drawing {
  const text = content.trim().replace(/^```\w*\s*\n([\s\S]*?)\n?```$/, "$1").trim();
  if (!text) throw new Error("the file is empty");
  if (kind === "mmd") return { mermaid: text };
  const data = JSON.parse(text);
  if (data?.type === "excalidraw" && Array.isArray(data.elements)) return { scene: { elements: data.elements, files: data.files } };
  const list: unknown = Array.isArray(data) ? data : data?.elements;
  const skeletons = Array.isArray(list) ? list.filter(isSkeleton) : [];
  if (skeletons.length === 0) throw new Error("it contains no shapes");
  return { skeletons };
}

const GAP = 80;
const left = (s: Shape) => Math.min(s.x, s.x + s.width);
const top = (s: Shape) => Math.min(s.y, s.y + s.height);
const right = (s: Shape) => Math.max(s.x, s.x + s.width);

export const isAgentDrawing = (s: object): boolean => !!(s as { customData?: { agentDrawing?: boolean } }).customData?.agentDrawing;

// Marks the shapes as the agent's and moves them where they belong: over its previous version, or
// else to the right of what is already on the canvas.
export function placeDrawing<T extends Shape>(current: readonly T[], drawing: readonly T[]): T[] {
  const visible = current.filter(s => !s.isDeleted);
  const previous = visible.filter(isAgentDrawing);
  const from = { x: Math.min(...drawing.map(left)), y: Math.min(...drawing.map(top)) };
  const to = previous.length ? { x: Math.min(...previous.map(left)), y: Math.min(...previous.map(top)) }
    : visible.length ? { x: Math.max(...visible.map(right)) + GAP, y: Math.min(...visible.map(top)) }
    : from;
  return drawing.map(s => ({ ...s, x: s.x + to.x - from.x, y: s.y + to.y - from.y, customData: { ...(s as { customData?: object }).customData, agentDrawing: true } }));
}

// Put at the prompt for the user to finish. One line, since a newline could send it.
export function askToDraw(stem: string): string {
  return `Draw on my xshell canvas by writing one file. For a flow or diagram write Mermaid to ${stem}.mmd. `
    + `For a screen or layout write JSON to ${stem}.json: a list of shapes like {"type":"rectangle","id":"a","x":0,"y":0,"width":200,"height":80,"backgroundColor":"#a5d8ff","label":{"text":"Hi"}}; `
    + `types are rectangle, ellipse, diamond, text (with "text" and "fontSize") and arrow (with "start":{"id":"a"} and "end":{"id":"b"}). `
    + `To change the drawing later, write the file again. Draw: `;
}
