// Native FileReader does the base64 encoding off the JS main thread — far cheaper than
// building a JSON number array (~4x the byte count) or hand-rolling btoa over a big buffer.
// Base64 of the content, without the data: prefix.
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
