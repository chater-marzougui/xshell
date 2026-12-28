import { useEffect, useRef } from "react";
import { Image } from "@tauri-apps/api/image";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { badgeText } from "../lib/badge";
import { detectPlatform } from "../shells";

// A red disc with a white number. 32 pixels, shown at 16: the number fills the disc.
function disc(text: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#d32f2f";
  context.beginPath();
  context.arc(16, 16, 16, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = "#fff";
  context.font = `bold ${text.length > 1 ? 20 : 25}px "Segoe UI", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, 16, 17);
  // Uint8Array: the clamped kind does not reach Rust as bytes.
  return new Uint8Array(context.getImageData(0, 0, 32, 32).data.buffer);
}

async function show(text: string) {
  const win = getCurrentWindow();
  if (detectPlatform() !== "windows") return win.setBadgeCount(text ? parseInt(text, 10) : undefined);
  if (!text) return win.setOverlayIcon(undefined);
  const image = await Image.new(disc(text), 32, 32);
  try { await win.setOverlayIcon(image); } finally { await image.close(); }
}

export function useTaskbarBadge(count: number, enabled: boolean) {
  const text = enabled ? badgeText(count) : "";
  // One after the other, so that a slow picture cannot land after a newer state.
  const queue = useRef(Promise.resolve());
  useEffect(() => { queue.current = queue.current.then(() => show(text)).catch(e => console.error(e)); }, [text]);
}
