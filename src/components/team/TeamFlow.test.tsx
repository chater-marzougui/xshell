// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "../../lib/teamLog";
import type { Tab } from "../../types";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
import { FlowOverview, TeamFlow } from "./TeamFlow";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });
const tab = (id: string): Tab => ({ id, type: "terminal", title: "chat", projectPath: `C:\\p\\${id}`, projectName: id, agent: "claude" });
const message = (from: string, to: string, text: string, at = 1): Message => ({ id: `${from}${to}${text}`, at, from, to, name: "old", text });
const team = { leader: tab("hub"), members: [tab("shop"), tab("site")], projectIcons: {} };
const messages = [message("you", "lead", "Do it"), message("lead", "shop", "Fix the door"), message("shop", "lead", "**Done**, see `a.ts`"), message("gone", "you", "bye"), message("you", "site", "", Date.now())];
const click = (el: Element) => act(() => { (el as HTMLElement).click(); });

test("the small picture has an arrow per message, between the right lanes", () => {
  const onToggle = vi.fn();
  act(() => root.render(<FlowOverview {...team} messages={messages} shown={false} onToggle={onToggle} />));
  const arrows = [...host.querySelectorAll<HTMLElement>(".flow-arrow")];
  expect(host.querySelectorAll(".flow-line")).toHaveLength(5); // you, orchestrator, shop, site, and one that left
  expect(arrows.map(a => a.className.match(/user|order|answer/)![0])).toEqual(["user", "order", "answer", "user", "user"]);
  expect(arrows[1].style.marginLeft).toBe("30%");
  expect(arrows[1].style.width).toBe("20%");
  expect([arrows[1], arrows[2]].map(a => a.classList.contains("right"))).toEqual([true, false]);
  expect(arrows.map(a => a.classList.contains("new"))).toEqual([false, false, false, false, true]);
  expect(host.textContent).toContain("5 messages");
  click(host.querySelector("button")!);
  expect(onToggle).toHaveBeenCalled();
  act(() => root.render(<FlowOverview {...team} messages={[]} shown={false} onToggle={onToggle} />));
  expect(host.textContent).toContain("Messages will show here");
});
test("all messages can be read whole, agents opened, and Escape goes back", () => {
  const onOpen = vi.fn(), onClose = vi.fn();
  act(() => root.render(<TeamFlow {...team} name="acme" messages={messages} tabStatus={{ shop: "working" }} reporting={new Set(["shop"])} onOpen={onOpen} onClose={onClose} />));
  const texts = [...host.querySelectorAll(".flow-text")];
  expect(texts.map(t => t.textContent)).toEqual(["Do it", "Fix the door", "Done, see a.ts", "bye", expect.stringContaining("Typed in its tab")]);
  expect(texts[1].getAttribute("title")).toMatch(/^Orchestrator to shop, /);
  click(texts[1]);
  expect(texts[1].getAttribute("aria-expanded")).toBe("true");
  const heads = [...host.querySelectorAll(".flow-head")];
  expect(heads.map(h => h.querySelector(".truncate")!.textContent)).toEqual(["You", "Orchestrator", "shop", "site", "old"]);
  expect(heads[4].classList.contains("gone")).toBe(true);
  click(heads[2]);
  expect(onOpen).toHaveBeenCalledWith("shop");
  act(() => { host.querySelector(".flow-scroll")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(onClose).toHaveBeenCalled();
});
