// Everything from a file that goes into the app's own page passes through here: the page can call
// the Tauri API, and the file may come from a repository nobody has read.

import DOMPurify from "dompurify";
import { Marked } from "marked";
import { highlightCode } from "./highlight";

// http, https, mailto, pictures as data, or no scheme at all.
const ADDRESS = /^(?:(?:https?|mailto):|data:image\/|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i;
const OWN_CLASS = /^(hljs(-[\w-]+)?|language-\S+|[a-z]+_)$/;

// Instances of our own: Mermaid puts hooks on the shared one.
const page = DOMPurify(window);
const drawing = DOMPurify(window);

page.addHook("uponSanitizeAttribute", (_, data) => {
  // DOMPurify lets any data: address pass on pictures.
  if ((data.attrName === "src" || data.attrName === "href") && !ADDRESS.test(data.attrValue.replace(/[\u0000-\u0020]/g, ""))) data.keepAttr = false;
  if (data.attrName === "class") {
    data.attrValue = data.attrValue.split(/\s+/).filter(c => OWN_CLASS.test(c)).join(" ");
    if (!data.attrValue) data.keepAttr = false;
  }
});
// Only the boxes of a task list.
page.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName !== "input") return;
  const input = node as HTMLInputElement;
  if (input.getAttribute("type") === "checkbox") input.setAttribute("disabled", "");
  else input.remove();
});

export function cleanHtml(html: string): string {
  return page.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "button", "select", "textarea", "dialog", "map", "area", "audio", "video", "source", "track", "picture"],
    FORBID_ATTR: ["style", "srcset", "background", "poster", "popover", "popovertarget"],
    ALLOWED_URI_REGEXP: ADDRESS,
    ALLOW_DATA_ATTR: false,
    // Puts "user-content-" before ids, so none can stand in for one of ours.
    SANITIZE_NAMED_PROPS: true,
  });
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function codeHtml(code: string, language: string): string {
  return `<pre><code class="hljs language-${escapeHtml(language || "text")}">${highlightCode(code, language)}</code></pre>`;
}

export function markdownHtml(text: string): string {
  const seen = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      code({ text, lang }) { return codeHtml(`${text}\n`, /^\S+/.exec(lang ?? "")?.[0] ?? ""); },
      heading({ tokens, depth }) {
        // The names GitHub gives.
        const name = this.parser.parseInline(tokens, this.parser.textRenderer).toLowerCase().replace(/<[^>]*>|[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "").trim().replace(/ /g, "-");
        const times = seen.get(name) ?? 0;
        seen.set(name, times + 1);
        return `<h${depth} id="${escapeHtml(times ? `${name}-${times}` : name)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
  });
  return cleanHtml(marked.parse(text, { async: false }));
}

// A drawing for an <img>, which needs well-formed XML and a size. Its style may stay: it can't leave the picture.
export function cleanSvg(svg: string): string | null {
  const body = drawing.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_ATTR: ["dominant-baseline"], SANITIZE_DOM: false, RETURN_DOM: true });
  const root = body?.querySelector("svg");
  if (!root) return null;
  const [, , width, height] = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (width > 0 && height > 0) { root.setAttribute("width", String(width)); root.setAttribute("height", String(height)); }
  return new XMLSerializer().serializeToString(root);
}
