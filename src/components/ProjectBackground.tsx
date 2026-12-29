// A project's picture over its terminals. A layer above the canvas, so agents that paint their own
// background don't leave holes in it.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { whileVisible } from "../lib/whileVisible";
import { isLight } from "../lib/themes";
import type { ProjectSettings } from "../types";
import "../styles/projects.css";

export const STRENGTH = { min: 5, max: 60, default: 20 };
export const PICTURE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" };
const RELEASE_MS = 10_000;
const CANT_READ = "This picture can't be read.";

export const strengthOf = (value: unknown) => typeof value === "number" ? Math.min(STRENGTH.max, Math.max(STRENGTH.min, value)) : STRENGTH.default;

interface Picture { url?: string; error?: string }
interface Shared extends Picture { holders: Set<(picture: Picture) => void> }

// Read once per path for everyone showing it, and freed when the last one lets go.
const pictures = new Map<string, Shared>();

function hold(path: string, changed: (picture: Picture) => void): () => void {
  let shared = pictures.get(path);
  if (!shared) {
    const entry: Shared = shared = { holders: new Set() };
    pictures.set(path, entry);
    const type = PICTURE_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
    (type ? invoke<ArrayBuffer>("read_file_bytes", { path }) : Promise.reject()).then(data => {
      if (pictures.get(path) !== entry) return; // let go while it was read
      entry.url = URL.createObjectURL(new Blob([data], { type }));
    }).catch(e => { entry.error = String(e).includes("too large") ? `${CANT_READ} This file is too large.` : CANT_READ; })
      .finally(() => entry.holders.forEach(tell => tell(entry)));
  }
  const entry = shared;
  entry.holders.add(changed);
  changed(entry);
  return () => {
    entry.holders.delete(changed);
    if (entry.holders.size > 0) return;
    pictures.delete(path);
    if (entry.url) URL.revokeObjectURL(entry.url);
  };
}

// `broken` is for a picture that was read but does not decode.
export function usePicture(path: string | undefined): Picture & { broken: () => void } {
  const [state, setState] = useState<Picture & { path?: string }>({});
  useEffect(() => path ? hold(path, ({ url, error }) => setState({ path, url, error })) : undefined, [path]);
  const picture = path && state.path === path ? state : {};
  return { url: picture.url, error: picture.error, broken: () => setState({ path, error: CANT_READ }) };
}

// `on` is the color behind the text, which may be light in a dark theme.
export function ProjectBackground({ background, on }: { background?: ProjectSettings["background"]; on?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const path = background?.path;
  useEffect(() => {
    if (!path) return;
    const held = whileVisible(() => setVisible(true), () => setVisible(false), RELEASE_MS);
    const observer = new IntersectionObserver(entries => held.shown(!!entries[entries.length - 1]?.isIntersecting));
    observer.observe(ref.current!);
    return () => { held.stop(); observer.disconnect(); setVisible(false); };
  }, [path]);
  const { url, broken } = usePicture(visible ? path : undefined);
  if (!path) return null;
  return (
    <div ref={ref} className="project-background" aria-hidden="true" style={{ opacity: strengthOf(background.strength) / 100, mixBlendMode: on && (isLight(on) ? "darken" : "lighten") || undefined }}>
      {url && <img src={url} alt="" draggable={false} onError={broken} />}
    </div>
  );
}
