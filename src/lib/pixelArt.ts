type Frame = string[]; // one string per row, one character per pixel, "." = empty

// Shown on a tab while its agent works.
export const FLAME = {
  width: 8,
  height: 9,
  colors: { r: "#ff4d2e", o: "#ff9a1f", y: "#ffd83d", w: "#fff7c2" } as Record<string, string>,
  frames: [
    [
      "...r....",
      "...rr...",
      "..ror...",
      ".rroor..",
      ".rooyor.",
      "rroyyor.",
      "royywyor",
      "roywwyor",
      ".royyor.",
    ],
    [
      "....r...",
      ".r..rr..",
      "...ror..",
      "..roor..",
      ".rooyor.",
      ".royyorr",
      "royywyor",
      "roywwyor",
      ".royyor.",
    ],
    [
      ".....r..",
      "...r....",
      "..rr.r..",
      "..roor..",
      ".royoor.",
      "rroyyor.",
      "roywyyor",
      "roywwyor",
      ".royyor.",
    ],
    [
      "..r.....",
      "...r..r.",
      "..rrr...",
      ".rooor..",
      ".royoor.",
      "rroyyorr",
      "royywyor",
      "roywwyor",
      ".royyor.",
    ],
  ] as Frame[],
};

// All frames next to each other as an SVG data URI, one unit per pixel.
export function spriteSheet(frames: Frame[], colors: Record<string, string>): string {
  const width = frames[0][0].length, height = frames[0].length;
  const paths = Object.entries(colors).map(([key, fill]) => {
    const pixels = frames.flatMap((frame, f) => frame.flatMap((row, y) => [...row].flatMap((c, x) => (c === key ? [`M${f * width + x} ${y}h1v1h-1z`] : []))));
    return `<path fill="${fill}" d="${pixels.join("")}"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${frames.length * width} ${height}" shape-rendering="crispEdges">${paths.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
