// @vitest-environment jsdom
// DOMPurify lets everything through in happy-dom.
import { expect, test } from "vitest";
import { cleanHtml, cleanSvg, markdownHtml } from "./safeHtml";

const dom = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t.content; };
const md = (text: string) => dom(markdownHtml(text));

test("a table", () => {
  const table = md("| a | b |\n|:--|--:|\n| 1 | **2** |").querySelector("table")!;
  expect([...table.querySelectorAll("th")].map(c => c.textContent)).toEqual(["a", "b"]);
  expect(table.querySelector("td strong")!.textContent).toBe("2");
  expect(table.querySelectorAll("th")[1].getAttribute("align")).toBe("right");
});
test("nested lists, task lists and quotes", () => {
  const page = md("- a\n  - b\n    1. c\n\n- [x] done\n- [ ] open\n\n> quoted\n> > twice");
  expect(page.querySelector("ul > li > ul > li > ol > li")!.textContent!.trim()).toBe("c");
  const boxes = [...page.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  expect(boxes.map(b => b.hasAttribute("checked"))).toEqual([true, false]);
  expect(boxes.every(b => b.hasAttribute("disabled"))).toBe(true);
  expect(page.querySelector("blockquote > blockquote")!.textContent!.trim()).toBe("twice");
});
test("code keeps its language and is coloured", () => {
  const [js, odd, plain] = md("```js title=x\nconst a = '<b>';\n```\n\n```nonsense\n<i>\n```\n\n```\nplain\n```").querySelectorAll("pre > code");
  expect(js.classList.contains("language-js")).toBe(true);
  expect(js.querySelector(".hljs-keyword")!.textContent).toBe("const");
  expect(js.textContent).toBe("const a = '<b>';\n");
  expect(odd.classList.contains("language-nonsense")).toBe(true);
  expect(odd.textContent).toBe("<i>\n");
  expect(plain.textContent).toBe("plain\n");
});
test("headings can be linked to, also twice the same", () => {
  expect([...md("# Été, *now*!\n## Part\n## Part").querySelectorAll("h1, h2")].map(h => h.id)).toEqual(["user-content-été-now", "user-content-part", "user-content-part-1"]);
});
test("ordinary HTML stays", () => {
  const page = md('<p align="center"><img src="logo.png" alt="Logo" width="80"> <kbd>Ctrl</kbd></p>\n\n<details><summary>More</summary>text</details>\n\n[site](https://a.b/c) [file](docs/a.md) [mail](mailto:a@b.c)');
  expect(page.querySelector("p")!.getAttribute("align")).toBe("center");
  expect(page.querySelector("img")!.getAttribute("src")).toBe("logo.png");
  expect(page.querySelector("summary")!.textContent).toBe("More");
  expect([...page.querySelectorAll("a")].map(a => a.getAttribute("href"))).toEqual(["https://a.b/c", "docs/a.md", "mailto:a@b.c"]);
});

test.each([
  "<script>alert(1)</script>", '<img src="x" onerror="alert(1)">', '<iframe src="https://a.b" srcdoc="<script>1</script>"></iframe>', "<style>body{display:none}</style>",
  '<form action="https://a.b"><button formaction="https://a.b">Sign in</button></form>', '<object data="a.swf"></object>', '<embed src="a.swf">', '<svg onload="alert(1)"><script>1</script></svg>',
  '<math><mi xlink:href="javascript:alert(1)">x</mi></math>', '<link rel="stylesheet" href="https://a.b/c.css">', '<base href="https://a.b">', '<meta http-equiv="refresh" content="0;url=https://a.b">',
  '<p style="position:fixed;inset:0" onclick="alert(1)">x</p>', '<map name="m"><area href="https://a.b"></map>', '<img srcset="file:///c:/a.png 1x">', '<video src="file:///c:/a" autoplay></video>',
  '<input type="password">', "<textarea>x</textarea>", '<details ontoggle="alert(1)" open>x</details>',
])("%s does no harm", html => {
  for (const page of [dom(cleanHtml(`<p>before</p>${html}<p>after</p>`)), md(`before\n\n${html}\n\nafter`)]) {
    expect(page.querySelector("script, style, form, button, iframe, object, embed, svg, math, link, base, meta, map, area, video, textarea, input")).toBeNull();
    for (const e of page.querySelectorAll("*")) for (const { name } of [...e.attributes]) expect(name).not.toMatch(/^on|^style$|^srcset$|^formaction$/);
    expect(page.textContent).toContain("before");
    expect(page.textContent).toContain("after");
  }
});
test("a quote that ends in another place does not smuggle anything in", () => {
  expect(cleanHtml('<p>a</p><noscript><p title="</noscript><img src=x onerror=alert(1)>">')).toBe("<p>a</p>");
});
test.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)", " javascript:alert(1)", "vbscript:x", "file:///c:/a", "data:text/html,<script>1</script>", "xpreview://localhost/a", "ms-settings:display", "tel:1"])("no link or picture goes to %s", address => {
  const page = dom(cleanHtml(`<a href="${address}">a</a><img src="${address}" alt="b">`));
  expect(page.querySelector("a")!.hasAttribute("href")).toBe(false);
  expect(page.querySelector("img")!.hasAttribute("src")).toBe(false);
});
test("a picture may carry its data", () => {
  expect(dom(cleanHtml('<img src="data:image/png;base64,AAAA">')).querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
});
// A page could otherwise dress up as the app.
test("the classes of the app can't be used", () => {
  expect(dom(cleanHtml('<div class="modal-overlay hljs-string language-js">x</div><p class="settings">y</p>')).querySelector("div")!.className).toBe("hljs-string language-js");
  expect(dom(cleanHtml('<p class="settings">y</p>')).querySelector("p")!.hasAttribute("class")).toBe(false);
});

test("a drawing keeps its look and gets a size, without script", () => {
  const svg = cleanSvg('<svg id="m" width="100%" viewBox="-8 -8 120.5 60" onload="alert(1)"><style>#m{fill:red}</style><script>alert(1)</script><a href="javascript:alert(1)"><text dominant-baseline="middle">Hi<br></text></a><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>')!;
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  expect([parsed.getAttribute("width"), parsed.getAttribute("height"), parsed.getAttribute("id")]).toEqual(["120.5", "60", "m"]);
  expect(svg).toContain("#m{fill:red}");
  expect(svg).toContain('dominant-baseline="middle"');
  expect(svg).not.toMatch(/script|onload|onerror|foreignObject/i);
  expect(cleanSvg("no drawing")).toBeNull();
});
