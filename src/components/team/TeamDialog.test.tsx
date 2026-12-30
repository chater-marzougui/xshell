// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../../types";

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, args: any): Promise<any> => args.encodedName === "C--p-mind" ? [{ id: "old", title: "Sprint work", agent: "claude", timestamp: "2026-12-01", project_path: "C:\\p\\mind" }] : []));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn(() => Promise.resolve({ set: vi.fn(), get: vi.fn() })) }));
import { TeamDialog } from "./TeamDialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement;
const onDone = vi.fn(), onCancel = vi.fn();
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); vi.clearAllMocks(); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });
const project = (name: string) => ({ name, path: `C:\\p\\${name}`, encoded_name: "", session_count: 0, last_active: "" });
const tabs: Tab[] = [{ id: "t1", type: "terminal", title: "Damage model", projectPath: "C:\\p\\car", agent: "claude", sessionId: "c" }];
const show = (more: any = {}) => act(async () => { root.render(<TeamDialog projects={[project("mind"), project("car"), project("my-secrets")]} projectIcons={{}} tabs={tabs} agents={["claude", "codex"]} defaultAgent="ask" onDone={onDone} onCancel={onCancel} {...more} />); });
const box = (name: string) => [...host.querySelectorAll<HTMLElement>(".team-choice")].find(r => r.textContent!.includes(name))!;
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const create = () => [...host.querySelectorAll("button")].find(b => /^(Create team|Add)$/.test(b.textContent!))!;

test("projects and their chats are chosen; an open chat is proposed first", async () => {
  await show();
  expect(create().disabled).toBe(true);
  expect(box("my-secrets").querySelector("input")!.disabled).toBe(true);
  expect(box("my-secrets").textContent).toContain("can't be added");
  await click(box("mind").querySelector("input")!);
  await click(box("car").querySelector("input")!);
  expect(box("car").querySelector("select")!.value).toBe("open:t1");
  const select = box("mind").querySelector("select")!;
  expect(select.value).toBe("new:claude");
  expect([...select.options].map(o => o.textContent)).toEqual(["New chat with Claude Code", "New chat with Codex", "Sprint work"]);
  await act(async () => { select.value = "past:old"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click(create());
  expect(onDone).toHaveBeenCalledWith("My team", [
    { project: expect.objectContaining({ name: "mind" }), choice: "past:old", session: expect.objectContaining({ id: "old" }) },
    { project: expect.objectContaining({ name: "car" }), choice: "open:t1", session: undefined },
  ], undefined);
});
test("adding to a team leaves out the projects it has and keeps its name", async () => {
  await show({ team: { name: "acme", paths: ["c:\\P\\Mind"] } });
  expect(box("mind").querySelector("input")!.disabled).toBe(true);
  expect(box("mind").textContent).toContain("Already in the team");
  expect(host.querySelector("input[type=text]")).toBeNull();
  await click(box("car").querySelector("input")!);
  await click(create());
  expect(onDone).toHaveBeenCalledWith("acme", [expect.objectContaining({ choice: "open:t1" })], undefined);
});
test("Escape closes it", async () => {
  await show();
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(onCancel).toHaveBeenCalled();
});
const choose = (label: string, value: string) => act(async () => { const s = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; s.value = value; s.dispatchEvent(new Event("change", { bubbles: true })); });
test("an orchestrator is chosen with its project and chat, which is then no member", async () => {
  await show();
  await choose("Orchestrator's project", "C:\\p\\car");
  const chat = host.querySelector<HTMLSelectElement>("select[aria-label=\"Orchestrator's chat\"]")!;
  expect([...chat.options].map(o => o.textContent)).toEqual(["New chat with Claude Code", "Damage model"]);
  expect(create().disabled).toBe(true); // nobody to lead yet
  await click(box("car").querySelector("input")!); await click(box("mind").querySelector("input")!);
  await choose("Orchestrator's chat", "open:t1");
  await click(create());
  expect(onDone).toHaveBeenCalledWith("My team", [expect.objectContaining({ choice: "new:claude" })], expect.objectContaining({ choice: "open:t1", project: expect.objectContaining({ name: "car" }) }));
});
test("a team gets an orchestrator later, but only one, and only some agents can be it", async () => {
  await show({ team: { name: "acme", paths: [], led: false } });
  await choose("Orchestrator's project", "C:\\p\\mind");
  await click(create());
  expect(onDone).toHaveBeenCalledWith("acme", [], expect.objectContaining({ choice: "new:claude" }));
  await show({ team: { name: "acme", paths: [], led: true } });
  expect(host.querySelector(".team-lead")).toBeNull();
  await show({ team: undefined, agents: ["codex"] });
  expect(host.querySelector(".team-lead")).toBeNull();
  await show({ team: undefined, agents: ["codex", "opencode"] });
  await choose("Orchestrator's project", "C:\\p\\mind");
  expect([...host.querySelector<HTMLSelectElement>("select[aria-label=\"Orchestrator's chat\"]")!.options].map(o => o.textContent)).toEqual(["New chat with opencode", "Sprint work"]);
});
