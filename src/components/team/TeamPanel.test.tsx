// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../../types";

const words = vi.hoisted(() => ({ said: "All **14** tests pass." as string | null }));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string): Promise<any> => cmd === "last_words" ? words.said : null));
const p = vi.hoisted(() => ({ sendPrompt: vi.fn(async (): Promise<string> => "sent"), hasUnsent: vi.fn(() => false), interrupt: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
vi.mock("../../lib/prompting", () => p);
import { TeamPanel } from "./TeamPanel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); vi.clearAllMocks(); p.sendPrompt.mockResolvedValue("sent"); p.hasUnsent.mockReturnValue(false); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, sessionId: `s-${id}`, projectPath: `C:\\p\\${id}`, projectName: id, agent: "claude", bundleId: "x", ...over });
const on = { open: vi.fn(), renew: vi.fn(), add: vi.fn(), hide: vi.fn() };
const show = async (more: any = {}) => {
  await act(async () => { root.render(<TeamPanel team={{ id: "x", name: "acme", color: "#123456", team: {} }} members={[tab("mind"), tab("car")]} tabStatus={{ car: "waiting" }} reporting={new Set(["mind", "car"])} projectIcons={{}} activeTabId="mind" onOpen={on.open} onRenew={on.renew} onAdd={on.add} onHide={on.hide} {...more} />); });
  return [...host.querySelectorAll<HTMLElement>(".team-member")];
};
const button = (el: Element, name: string) => [...el.querySelectorAll("button")].find(b => b.textContent === name);
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const write = (el: Element, text: string) => act(async () => { const t = el.querySelector("textarea")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(t, text); t.dispatchEvent(new Event("input", { bubbles: true })); });
const enter = (el: Element, more = {}) => act(async () => { el.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...more })); });

test("every member shows its project, state and last words", async () => {
  const [mind, car] = await show();
  expect(host.querySelector(".team-head")!.textContent).toContain("acme");
  expect(mind.textContent).toContain("mind");
  expect(mind.querySelector(".team-state")!.textContent).toBe("Ready");
  expect(mind.querySelector(".team-last")!.textContent).toBe("All 14 tests pass.");
  expect(car.querySelector(".team-state")!.textContent).toBe("Needs you");
  expect(button(car, "Answer")).toBeTruthy();
  expect(car.querySelector("textarea")).toBeNull(); // keys would answer its question
  await click(button(car, "Answer")!);
  expect(on.open).toHaveBeenCalledWith("car");
});
test("a message goes to the agent with Enter, and is shown while it works", async () => {
  const [mind] = await show();
  await write(mind, "fix it");
  await enter(mind, { shiftKey: true });
  expect(p.sendPrompt).not.toHaveBeenCalled();
  await enter(mind);
  expect(p.sendPrompt).toHaveBeenCalledWith("mind", "fix it", false);
  expect(mind.querySelector("textarea")!.value).toBe("");
  const [working] = await show({ tabStatus: { mind: "working" } });
  expect(working.querySelector(".team-last")!.textContent).toBe("You: fix it");
  expect(button(working, "New conversation")).toBeUndefined();
  await click(button(working, "Stop")!);
  expect(p.interrupt).toHaveBeenCalledWith("mind");
});
test("unsent text in the tab holds the message back until the user decides", async () => {
  p.sendPrompt.mockResolvedValueOnce("unsent");
  const [mind] = await show();
  await write(mind, "fix it"); await enter(mind);
  expect(mind.querySelector("textarea")!.value).toBe("fix it");
  expect(mind.querySelector("[role=alert]")!.textContent).toContain("unsent text");
  await click(button(mind, "Send anyway")!);
  expect(p.sendPrompt).toHaveBeenLastCalledWith("mind", "fix it", true);
  expect(mind.querySelector("[role=alert]")).toBeNull();
});
test("an agent that has ended is said so", async () => {
  p.sendPrompt.mockResolvedValueOnce("closed");
  const [mind] = await show();
  await write(mind, "fix it"); await enter(mind);
  expect(mind.querySelector("[role=alert]")!.textContent).toContain("not running");
  expect(mind.querySelector("textarea")!.value).toBe("fix it");
});
test("a new conversation is not started over unsent text", async () => {
  const [mind] = await show();
  p.hasUnsent.mockReturnValue(true);
  await click(button(mind, "New conversation")!);
  expect(on.renew).not.toHaveBeenCalled();
  expect(mind.querySelector("[role=alert]")!.textContent).toContain("unsent text");
  p.hasUnsent.mockReturnValue(false);
  await click(button(mind, "New conversation")!);
  expect(on.renew).toHaveBeenCalledWith("mind");
});
test("one that has not started can only be opened, shells take no messages", async () => {
  const [mind, sh] = await show({ members: [tab("mind"), tab("sh", { shellMode: "raw", title: "PowerShell" })], reporting: new Set() });
  expect(mind.querySelector(".team-state")!.textContent).toBe("Not ready");
  expect(mind.querySelector("textarea")).toBeNull();
  expect(sh).toBeUndefined();
});
test("the last words are read again when the agent is done", async () => {
  await show({ tabStatus: { mind: "working" } });
  invoke.mockClear();
  words.said = "Now done";
  const [mind] = await show({ tabStatus: { mind: "done" } });
  expect(invoke).toHaveBeenCalledWith("last_words", { agent: "claude", sessionId: "s-mind", projectPath: "C:\\p\\mind", waiting: false });
  expect(mind.querySelector(".team-last")!.textContent).toBe("Now done");
});
