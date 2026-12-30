// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../../types";

const words = vi.hoisted(() => ({ said: "All **14** tests pass." as string | null }));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string): Promise<any> => cmd === "last_words" ? words.said : null));
const p = vi.hoisted(() => ({ sendPrompt: vi.fn(async (): Promise<string> => "sent"), hasUnsent: vi.fn(() => false), interrupt: vi.fn(), userTalked: vi.fn(), listeners: new Set<(id: string) => void>(), onTalk: (l: any) => { p.listeners.add(l); return () => p.listeners.delete(l); } }));
const teamWork = { messages: {} as any, work: {} as any, holds: {} as any, heard: 0, set: vi.fn(), release: vi.fn(), drop: vi.fn(), report: vi.fn(), moved: vi.fn(), handover: vi.fn(), endHandover: vi.fn() };
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
vi.mock("../../lib/prompting", () => p);
import { TeamPanel } from "./TeamPanel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); vi.clearAllMocks(); p.sendPrompt.mockResolvedValue("sent"); p.hasUnsent.mockReturnValue(false); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, sessionId: `s-${id}`, projectPath: `C:\\p\\${id}`, projectName: id, agent: "claude", bundleId: "x", ...over });
const on = { open: vi.fn(), renew: vi.fn(), add: vi.fn(), hide: vi.fn(), handover: vi.fn(), notes: vi.fn(async () => false), end: vi.fn() };
const show = async (more: any = {}) => {
  await act(async () => { root.render(<TeamPanel teamWork={teamWork} team={{ id: "x", name: "acme", color: "#123456", team: {} }} members={[tab("mind"), tab("car")]} tabStatus={{ car: "waiting" }} reporting={new Set(["mind", "car"])} projectIcons={{}} activeTabId="mind" onOpen={on.open} onRenew={on.renew} onAdd={on.add} onHide={on.hide} onHandover={on.handover} onNotes={on.notes} onEndHandover={on.end} onReorder={() => {}} {...more} />); });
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
test("the user's own message is known as theirs", async () => {
  const [mind] = await show();
  await write(mind, "fix it"); await enter(mind);
  expect(p.userTalked).toHaveBeenCalledWith("mind", "fix it");
});
test("without an orchestrator there is nothing about its prompts", async () => {
  await show();
  expect(host.querySelector(".team-orders")).toBeNull();
});
const led = (work: any, holds: any) => { const lead = tab("lead", { leads: true }); return show({ leader: lead, members: [tab("mind"), lead], teamWork: { ...teamWork, work: { x: { out: [], reports: [], asked: [], ...work } }, holds } }); };
test("the orchestrator stands first, with how its prompts are sent, and pause", async () => {
  const [first, mind, ...more] = await led({}, {});
  expect(first.textContent).toContain("Orchestrator");
  expect(mind.textContent).not.toContain("Orchestrator");
  expect(more).toEqual([]);
  const select = host.querySelector<HTMLSelectElement>(".team-orders select")!;
  await act(async () => { select.value = "ask"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(teamWork.set).toHaveBeenCalledWith("x", { ask: true });
  await click(button(host, "Pause")!);
  expect(teamWork.set).toHaveBeenLastCalledWith("x", { paused: true });
  await led({ paused: true }, {});
  await click(button(host, "Continue")!);
  expect(teamWork.set).toHaveBeenLastCalledWith("x", { paused: false });
});
test("held prompts show why, and are sent or dropped", async () => {
  const out = [{ id: "1", to: "mind", name: "mind", text: "fix the door" }, { id: "2", to: "mind", name: "mind", text: "", fresh: true }];
  const [, mind] = await led({ out, ask: true }, { 1: { why: "Waits for your OK", now: true }, 2: { why: "Waits for the one before", now: false } });
  const [one, two] = [...mind.querySelectorAll(".team-held")];
  expect(one.textContent).toContain("fix the door");
  expect(two.textContent).toContain("New conversation");
  expect(button(two, "Send now")).toBeUndefined();
  await click(button(one, "Send")!);
  expect(teamWork.release).toHaveBeenCalledWith("x", "1");
  await click(button(two, "Drop")!);
  expect(teamWork.drop).toHaveBeenCalledWith("x", "2");
});
test("answers that wait for the orchestrator can be given now, not when keys would answer its question", async () => {
  const reports = [{ from: "mind", kind: "answer", text: "a" }, { from: "mind", kind: "note", text: "n" }];
  const [first] = await led({ reports }, { x: { why: "you have unsent text in its tab", now: true } });
  expect(first.textContent).toContain("1 answer waits: you have unsent text");
  await click(button(first, "Give now")!);
  expect(teamWork.report).toHaveBeenCalledWith("x");
  const [asks] = await led({ reports }, { x: { why: "it asks you something", now: false } });
  expect(button(asks, "Give now")).toBeUndefined();
});
test("a turn too short to be seen at work is still shown", async () => {
  vi.useFakeTimers();
  try {
    words.said = "Old";
    await show();
    words.said = "Quick answer";
    act(() => p.listeners.forEach(l => l("mind")));
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(host.querySelectorAll(".team-last")[0].textContent).toBe("Quick answer");
    words.said = "To the orchestrator";
    const [mind] = await show({ teamWork: { ...teamWork, heard: 1 } });
    expect(mind.querySelector(".team-last")!.textContent).toBe("To the orchestrator");
  } finally { vi.useRealTimers(); }
});
test("the project is the headline, its chat stands below", async () => {
  const [mind] = await show({ members: [tab("mind", { title: "Questions about car" })] });
  expect(mind.querySelector(".team-title")!.textContent).toBe("mind");
  expect(mind.querySelector(".team-project")!.textContent).toBe("Questions about car");
  const [bare] = await show({ members: [tab("mind", { title: "Notes", projectName: undefined })] });
  expect(bare.querySelector(".team-title")!.textContent).toBe("Notes");
});
test("the handover is started, watched and confirmed from the panel", async () => {
  await led({}, {});
  expect(button(host, "Open notes")).toBeUndefined();
  await click(button(host, "Hand over")!);
  expect(on.handover).toHaveBeenCalled();
  await led({ notes: "C:\\n.md", handover: { words: "", before: {}, changed: ["C:\\p\\mind"] } }, {});
  expect(button(host, "Hand over")).toBeUndefined();
  expect(host.querySelector(".team-handover [role=alert]")!.textContent).toContain("began: mind.");
  await click(button(host, "Open notes")!);
  expect(on.notes).toHaveBeenCalled();
  expect(host.querySelector("[role=status]")!.textContent).toContain("not written them yet");
  await click(button(host, "Take over")!);
  expect(on.end).toHaveBeenLastCalledWith(true);
  await click(button(host, "Stop handover")!);
  expect(on.end).toHaveBeenLastCalledWith(false);
  await led({ notes: "C:\\n.md" }, {});
  expect(button(host, "Open notes")).toBeTruthy();
  expect(button(host, "Take over")).toBeUndefined();
});
test("a chat that is only asked keeps its conversation", async () => {
  const [mind] = await show({ members: [tab("mind", { source: { team: "x", close: true } })] });
  expect(mind.textContent).toContain("Only asked");
  expect(button(mind, "New conversation")).toBeUndefined();
});
test("agents are put in another order by dragging, the orchestrator and older chats stay", async () => {
  const lead = tab("lead", { leads: true }), onReorder = vi.fn();
  const rows = await show({ leader: lead, members: [lead, tab("a"), tab("b"), tab("old", { source: { team: "x", close: true } })], onReorder });
  expect(rows.map(r => r.dataset.idx)).toEqual([undefined, "0", "1", undefined]);
  const fire = (type: string, y: number, on: EventTarget = window) => act(async () => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 5, clientY: y, button: 0 })); });
  document.elementFromPoint = () => rows[2]; document.elementsFromPoint = () => [];
  rows[2].getBoundingClientRect = () => ({ left: 0, top: 100, width: 300, height: 100 }) as DOMRect;
  await fire("pointerdown", 20, rows[1].querySelector(".team-top")!);
  await fire("pointermove", 190);
  expect(rows[2].querySelector(".team-drop-after")).toBeTruthy();
  await fire("pointerup", 190);
  expect(onReorder).toHaveBeenCalledWith(["b", "a"]);
  await fire("pointerdown", 20, rows[1].querySelector(".team-last")!); // selecting text is no drag
  await fire("pointermove", 190);
  expect(document.querySelector(".drag-ghost")).toBeNull();
});
test("the picture of the messages is there with an orchestrator only", async () => {
  await show();
  expect(host.querySelector(".flow-small")).toBeNull();
  const lead = tab("lead", { leads: true }), onFlow = vi.fn();
  await show({ leader: lead, members: [lead, tab("mind")], onFlow });
  await click(host.querySelector(".flow-small")!);
  expect(onFlow).toHaveBeenCalled();
});
