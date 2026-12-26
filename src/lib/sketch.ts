// The parts of an Excalidraw element that matter here.
export interface Shape {
  id: string; type: string; x: number; y: number; width: number; height: number;
  isDeleted?: boolean; containerId?: string | null; frameId?: string | null;
}

// Linear shapes drawn to the left or upwards have a negative size.
const span = (start: number, size: number) => [Math.min(start, start + size), Math.max(start, start + size)];
function overlap(a: Shape, b: Shape): boolean {
  const [ax1, ax2] = span(a.x, a.width), [bx1, bx2] = span(b.x, b.width);
  const [ay1, ay2] = span(a.y, a.height), [by1, by2] = span(b.y, b.height);
  return ax1 <= bx2 && bx1 <= ax2 && ay1 <= by2 && by1 <= ay2;
}

// The selected shapes with what belongs to them: text inside, content of frames, and a picture
// they are drawn on, since a circle means little without its screenshot. No selection: everything.
export function shapesToSend<T extends Shape>(shapes: readonly T[], selected: Record<string, boolean>): T[] {
  const visible = shapes.filter(s => !s.isDeleted);
  const picked = visible.filter(s => selected[s.id]);
  if (picked.length === 0) return visible;
  const ids = new Set(picked.map(s => s.id));
  for (const s of visible) if (s.frameId && ids.has(s.frameId)) ids.add(s.id);
  for (const s of visible) if (s.containerId && ids.has(s.containerId)) ids.add(s.id);
  return visible.filter(s => ids.has(s.id) || (s.type === "image" && picked.some(p => overlap(s, p))));
}

// Agents shrink larger images themselves, which blurs small text.
const MAX_EXPORT_PX = 2000;

export function exportSize(width: number, height: number): { width: number; height: number; scale: number } {
  const scale = Math.min(2, MAX_EXPORT_PX / Math.max(width, height, 1));
  return { width: width * scale, height: height * scale, scale };
}

export const sketchName = (path: string): string => (path.split(/[\\/]/).pop() || "").replace(/\.excalidraw$/i, "");

// Without spaces the path needs no quotes at the prompt.
export function imageFileName(path: string): string {
  return `${sketchName(path).replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "sketch"}.png`;
}

export const isImagePath = (path: string): boolean => /[^\\/]\.(png|jpe?g|gif|webp|svg)$/i.test(path);
