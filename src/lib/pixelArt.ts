// Pixel art shown on a tab while its agent works. One string per row, one character per pixel,
// "." = empty. The built-in ones have 4 frames of 9 rows; drawings of the user may have other sizes.
export interface Sprite { colors: Record<string, string>; frames: string[][] }

export const SPRITES: Record<string, Sprite> = {
  flame: {
    colors: { r: "#ff4d2e", o: "#ff9a1f", y: "#ffd83d", w: "#fff7c2" },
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
    ],
  },
  pan: {
    colors: { s: "#8c9ac0", h: "#ff4d2e", p: "#ffd069", b: "#e0842a", o: "#ff9a1f", y: "#ffd83d" },
    frames: [
      [
        "..........",
        "..........",
        "..........",
        "..........",
        ".pppppp...",
        "sbbbbbbshh",
        ".ssssss...",
        "..o..o....",
        ".oyooyo...",
      ],
      [
        "..........",
        "..........",
        "..pppp....",
        ".bbbbbb...",
        "..........",
        "s......shh",
        ".ssssss...",
        "...oo.....",
        ".ooyyoo...",
      ],
      [
        "...pb.....",
        "...pb.....",
        "...pb.....",
        "...pb.....",
        "..........",
        "s......shh",
        ".ssssss...",
        "..o..o....",
        ".oyooyo...",
      ],
      [
        "..........",
        "..........",
        ".bbbbbb...",
        "..pppp....",
        "..........",
        "s......shh",
        ".ssssss...",
        "...oo.....",
        ".ooyyoo...",
      ],
    ],
  },
  potion: {
    colors: { c: "#5ab8f0", g: "#2fd17a", l: "#b2ff59" },
    frames: [
      [
        "........",
        "...l....",
        "..cccc..",
        "..c..c..",
        ".c....c.",
        "cggggggc",
        "cgglgggc",
        "cggggggc",
        ".cccccc.",
      ],
      [
        "...l....",
        "........",
        "..cccc..",
        "..c.lc..",
        ".c....c.",
        "cgggglgc",
        "cggggggc",
        "cglggggc",
        ".cccccc.",
      ],
      [
        "....l...",
        "..l.....",
        "..cccc..",
        "..c..c..",
        ".c..l.c.",
        "cggggggc",
        "cglggggc",
        "cggggglc",
        ".cccccc.",
      ],
      [
        "........",
        "....l...",
        "..cccc..",
        "..cl.c..",
        ".c....c.",
        "cglggggc",
        "cggggglc",
        "cgglgggc",
        ".cccccc.",
      ],
    ],
  },
  rocket: {
    colors: { b: "#4f86ff", c: "#c9f0ff", r: "#ff3d5a", o: "#ff9a1f", y: "#ffd83d" },
    frames: [
      [
        "...bb...",
        "..bbbb..",
        "..bccb..",
        "..bccb..",
        "..bbbb..",
        ".rbbbbr.",
        "rrbbbbrr",
        "...yo...",
        "...o....",
      ],
      [
        "...bb...",
        "..bbbb..",
        "..bccb..",
        "..bccb..",
        "..bbbb..",
        ".rbbbbr.",
        "rrbbbbrr",
        "..oyyo..",
        "...oo...",
      ],
      [
        "...bb...",
        "..bbbb..",
        "..bccb..",
        "..bccb..",
        "..bbbb..",
        ".rbbbbr.",
        "rrbbbbrr",
        "...oy...",
        "....o...",
      ],
      [
        "...bb...",
        "..bbbb..",
        "..bccb..",
        "..bccb..",
        "..bbbb..",
        ".rbbbbr.",
        "rrbbbbrr",
        "..oyyo..",
        "..o..o..",
      ],
    ],
  },
  hammer: {
    colors: { s: "#8c9ac0", h: "#e0842a", a: "#9b6bff", y: "#ffc21a" },
    frames: [
      [
        ".sss......",
        ".ssshhhhh.",
        ".sss......",
        "..........",
        "..........",
        "..........",
        "aaaaaaaa..",
        "..aaaa....",
        ".aaaaaa...",
      ],
      [
        "..........",
        ".sss......",
        ".ssshhhhh.",
        ".sss......",
        "..........",
        "..........",
        "aaaaaaaa..",
        "..aaaa....",
        ".aaaaaa...",
      ],
      [
        "..........",
        "..........",
        "y...y.....",
        ".sss......",
        ".ssshhhhh.",
        "ysssy.....",
        "aaaaaaaa..",
        "..aaaa....",
        ".aaaaaa...",
      ],
      [
        "..........",
        ".sss.y....",
        ".ssshhhhh.",
        "ysss......",
        ".....y....",
        "..........",
        "aaaaaaaa..",
        "..aaaa....",
        ".aaaaaa...",
      ],
    ],
  },
  cup: {
    colors: { m: "#ff4f7b", k: "#8a4b2a", t: "#4cc3ff" },
    frames: [
      [
        "..t..t....",
        "...t..t...",
        "...t..t...",
        "..t..t....",
        ".mkkkkm...",
        ".mmmmmmmm.",
        ".mmmmmm.m.",
        ".mmmmmmmm.",
        "..mmmm....",
      ],
      [
        "...t..t...",
        "...t..t...",
        "..t..t....",
        "..t..t....",
        ".mkkkkm...",
        ".mmmmmmmm.",
        ".mmmmmm.m.",
        ".mmmmmmmm.",
        "..mmmm....",
      ],
      [
        "...t..t...",
        "..t..t....",
        "..t..t....",
        "...t..t...",
        ".mkkkkm...",
        ".mmmmmmmm.",
        ".mmmmmm.m.",
        ".mmmmmmmm.",
        "..mmmm....",
      ],
      [
        "..t..t....",
        "..t..t....",
        "...t..t...",
        "...t..t...",
        ".mkkkkm...",
        ".mmmmmmmm.",
        ".mmmmmm.m.",
        ".mmmmmmmm.",
        "..mmmm....",
      ],
    ],
  },
  kamehameha: {
    colors: { y: "#ffd83d", s: "#ffb98a", o: "#ff7a1f", b: "#3f74ff", c: "#4cc3ff", w: "#e2f8ff" },
    frames: [
      [
        "..y.yy.y........",
        "...yyyyyy.......",
        "...yyss.........",
        "....sss.........",
        "....ooo.........",
        ".ccsooo.........",
        ".cc.bbb.........",
        "...ooooo........",
        "...bb.bb........",
      ],
      [
        ".y..yy.y........",
        "..yyyyyy........",
        "...yyss.........",
        ".c..sss.........",
        "cwcsooo.........",
        "wwwsooo.........",
        "cwc.bbb.........",
        ".c.ooooo........",
        "...bb.bb........",
      ],
      [
        "..y.yy.y........",
        "...yyyyyy.......",
        "...yyss.........",
        "....sss..cc.....",
        "....ooosscwwc...",
        "....ooosscwwc...",
        "....bbb..cc.....",
        "...ooooo........",
        "..bb...bb.......",
      ],
      [
        ".y..yy.y........",
        "..yyyyyy........",
        "...yyss...ccccc.",
        "....sss.cccwwwcc",
        "....ooosswwwwwww",
        "....ooosswwwwwww",
        "....bbb.cccwwwcc",
        "...ooooo..ccccc.",
        "..bb...bb.......",
      ],
    ],
  },
  rasengan: {
    colors: { d: "#2f6bff", c: "#4cc3ff", w: "#e2f8ff", s: "#ffb98a", o: "#ff7a1f" },
    frames: [
      [
        "...dcw...",
        "..dcwww..",
        ".ddwwdcw.",
        ".cdwwwdc.",
        ".wcdwwdd.",
        "..wwwcd..",
        "...wcd...",
        "..ssssss.",
        "...ssssoo",
      ],
      [
        "...ddd...",
        "..ddcwc..",
        ".wddwcww.",
        ".wcwwwcw.",
        ".wwcwddw.",
        "..cwcdd..",
        "...ddd...",
        "..ssssss.",
        "...ssssoo",
      ],
      [
        "...wcd...",
        "..wcddd..",
        ".wwdwwcd.",
        ".cwwwwwc.",
        ".dcwwdww.",
        "..dddcw..",
        "...dcw...",
        "..ssssss.",
        "...ssssoo",
      ],
      [
        "...www...",
        "..cwcdd..",
        ".dwcwddd.",
        ".dcwwwcd.",
        ".dddwcwd.",
        "..ddcwc..",
        "...www...",
        "..ssssss.",
        "...ssssoo",
      ],
    ],
  },
  bars: {
    colors: { o: "#d97757", y: "#f2b36b" },
    frames: [
      [
        "oo......",
        "oo......",
        "oo....oo",
        "oo....oo",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
      ],
      [
        "...yy...",
        "...yy...",
        "...yy...",
        "...yy...",
        "...yy...",
        "oo.yy...",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
      ],
      [
        "......oo",
        "......oo",
        "oo....oo",
        "oo....oo",
        "oo....oo",
        "oo....oo",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
      ],
      [
        "........",
        "........",
        "...yy...",
        "...yy...",
        "...yy.oo",
        "...yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
        "oo.yy.oo",
      ],
    ],
  },
};

// All frames next to each other as an SVG data URI, one unit per pixel.
export function spriteSheet({ colors, frames }: Sprite): string {
  const width = frames[0][0].length, height = frames[0].length;
  const pixels = new Map(Object.keys(colors).map(key => [key, [] as string[]]));
  frames.forEach((frame, f) => frame.forEach((row, y) => [...row].forEach((c, x) => pixels.get(c)?.push(`M${f * width + x} ${y}h1v1h-1z`))));
  const paths = Object.entries(colors).map(([key, fill]) => `<path fill="${fill}" d="${pixels.get(key)!.join("")}"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${frames.length * width} ${height}" shape-rendering="crispEdges">${paths.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// A drawing from a .json file, which may hold anything. Colors end up inside an SVG.
export function parseDrawing(text: string): Sprite {
  const fail = (why: string): never => { throw new Error(why); };
  let data: { colors?: unknown; frames?: unknown } | null = null;
  try { data = JSON.parse(text); } catch { fail("Not a JSON file"); }
  const { colors, frames } = data ?? {};
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) fail('"colors" is missing');
  for (const [key, color] of Object.entries(colors as object)) {
    if (key.length !== 1 || key === ".") fail('Each color needs a name of one character, not "."');
    if (typeof color !== "string" || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) fail("Colors must be #rgb or #rrggbb");
  }
  if (!Array.isArray(frames) || frames.length < 1 || frames.length > 24) fail('"frames" must hold 1 to 24 frames');
  const all = frames as unknown[][];
  const rows = Array.isArray(all[0]) ? all[0].length : 0;
  if (rows < 1 || rows > 32) fail("A frame has 1 to 32 rows");
  const columns = typeof all[0][0] === "string" ? all[0][0].length : 0;
  if (columns < 1 || columns > 64) fail("A row has 1 to 64 pixels");
  for (const frame of all) {
    if (!Array.isArray(frame) || frame.length !== rows) fail("All frames need the same number of rows");
    for (const row of frame) {
      if (typeof row !== "string" || row.length !== columns) fail("All rows need the same length");
      for (const c of row as string) if (c !== "." && !(c in (colors as object))) fail(`No color for "${c}"`);
    }
  }
  return { colors, frames } as Sprite;
}
