// The animations a tab shows while its agent works: the built-in pixel art, and the user's own
// pictures, which are read from the app's animations folder.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getAppearance, subscribe, useAppearance } from "./appearance";
import { parseDrawing, SPRITES, spriteSheet } from "./pixelArt";

// `file`: name in the app's own animations folder. `frames`: pictures side by side; 1 for a GIF or a still one.
export interface CustomAnimation { id: string; name: string; file: string; frames: number }
// As drawn on a tab, in CSS px. `still` stands in where motion is reduced and the file moves by itself.
export interface Picture { src: string; still?: string; width: number; height: number; frames: number; pixelated: boolean }
// The image itself, before the user's number of frames is known.
export interface Loaded { src: string; still?: string; w: number; h: number; frames?: number }
// `picture`: undefined while loading, null when the file is missing or broken.
export interface Animation { id: string; name: string; own?: CustomAnimation; picture: Picture | null | undefined }

const HEIGHT = 18, MAX_WIDTH = 40, PIXEL = 2;

export function drawnSize(w: number, h: number): { width: number; height: number } {
  const width = Math.min(MAX_WIDTH, (HEIGHT * w) / h);
  return { width, height: (width * h) / w };
}

export const guessFrames = (w: number, h: number): number => (w % h === 0 && w / h <= 24 ? Math.max(1, w / h) : 1);
export const speedOf = (speed: number): number => (Number.isFinite(speed) ? Math.min(2, Math.max(0.5, speed)) : 1);

export const BUILT_IN: (Animation & { picture: Picture })[] = Object.entries(SPRITES).map(([id, sprite]) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  picture: { src: spriteSheet(sprite), width: sprite.frames[0][0].length * PIXEL, height: HEIGHT, frames: sprite.frames.length, pixelated: true },
}));

// The first frame of a picture, to show where motion is reduced.
function firstFrame(image: HTMLImageElement): string | undefined {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context?.drawImage(image, 0, 0);
    return context ? canvas.toDataURL() : undefined;
  } catch { return undefined; }
}

export async function loadPicture(file: string): Promise<Loaded> {
  const data = await invoke<string>("read_animation", { file });
  if (file.endsWith(".json")) {
    const sprite = parseDrawing(data);
    return { src: spriteSheet(sprite), w: sprite.frames[0][0].length, h: sprite.frames[0].length, frames: sprite.frames.length };
  }
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ src: data, still: firstFrame(image), w: image.naturalWidth, h: image.naturalHeight });
    image.onerror = () => reject(new Error("The picture can't be shown"));
    image.src = data;
  });
}

export function pictureFrom({ src, still, w, h, frames: drawn }: Loaded, frames: number): Picture {
  const count = drawn ?? Math.min(24, Math.max(1, Math.round(frames) || 1));
  const each = drawn ? w : w / count;
  // Small pictures are pixel art, which blurs when smoothed.
  return { src, still: count === 1 ? still : undefined, ...drawnSize(each, h), frames: count, pixelated: h <= HEIGHT * PIXEL };
}

const cache = new Map<string, Loaded | null | "loading">();
const listeners = new Set<() => void>();
let version = 0;
const put = (file: string, value: Loaded | null) => { cache.set(file, value); version++; listeners.forEach(fn => fn()); };

// settings.json may hold anything.
const ownOnes = (): CustomAnimation[] => getAppearance().customAnimations.filter(a => typeof a?.id === "string" && typeof a.name === "string" && typeof a.file === "string");

// Loaded as soon as they are known, so they are there when an agent starts.
function loadNew(): void {
  for (const { file } of ownOnes()) {
    if (cache.has(file)) continue;
    cache.set(file, "loading");
    loadPicture(file).then(loaded => put(file, loaded), () => put(file, null));
  }
}
subscribe(loadNew);
loadNew();

export function pictureOf(own: CustomAnimation): Picture | null | undefined {
  const loaded = cache.get(own.file);
  return loaded === "loading" || loaded === undefined ? undefined : loaded && pictureFrom(loaded, own.frames);
}

export const markBroken = (file: string): void => put(file, null);

const listen = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function useAnimations(): Animation[] {
  useAppearance();
  useSyncExternalStore(listen, () => version);
  return [...BUILT_IN, ...ownOnes().map(own => ({ id: own.id, name: own.name, own, picture: pictureOf(own) }))];
}

export const deleteFile = (file: string): void => { invoke("delete_animation", { file })?.catch(() => {}); };

// Copies the file into the app's folder. It is removed again when it can't be shown.
export async function importAnimation(path: string): Promise<{ id: string; name: string; file: string; info: Loaded }> {
  const file = await invoke<string>("import_animation", { path });
  try {
    const info = await loadPicture(file);
    put(file, info); // no second read, and no "Loading…" once it is added
    const name = path.split(/[\\/]/).pop()!.replace(/\.[^.]*$/, "").slice(0, 40).trim() || "Animation";
    return { id: file.replace(/\.[^.]*$/, ""), name, file, info };
  } catch (error) {
    deleteFile(file);
    throw error;
  }
}
