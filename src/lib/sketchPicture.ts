import { invoke } from "@tauri-apps/api/core";

const FALLBACK_SIZE = 600; // an SVG may have no size of its own

export interface Picture {
  element: { type: "image"; id: string; fileId: string; status: "saved"; scale: [number, number]; x: number; y: number; width: number; height: number };
  file: { id: string; mimeType: string; dataURL: string; created: number };
}

// An image file as an Excalidraw element with its data, centred on a point.
export async function loadPicture(path: string, centre = { x: 0, y: 0 }): Promise<Picture> {
  const dataURL = await invoke<string>("read_image_base64", { path });
  const img = new Image();
  img.src = dataURL;
  await img.decode();
  const width = img.naturalWidth || FALLBACK_SIZE, height = img.naturalHeight || FALLBACK_SIZE;
  const fileId = crypto.randomUUID();
  return {
    element: { type: "image", id: crypto.randomUUID(), fileId, status: "saved", scale: [1, 1], x: centre.x - width / 2, y: centre.y - height / 2, width, height },
    file: { id: fileId, mimeType: dataURL.slice(5, dataURL.indexOf(";")), dataURL, created: Date.now() },
  };
}

// A new sketch with an image to draw on. Returns its path.
export async function sketchOnImage(root: string, imagePath: string): Promise<string> {
  const [path, { element, file }] = await Promise.all([invoke<string>("new_sketch", { root }), loadPicture(imagePath)]);
  await invoke("save_sketch", { path, content: JSON.stringify({ type: "excalidraw", version: 2, elements: [element], files: { [file.id]: file } }) });
  return path;
}
