// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../../types";

const session = (id: string, n: number, over: any = {}) => ({ id, title: `Chat ${id}`, agent: "claude", timestamp: new Date(Date.now() - n * 86400_000).toISOString(), message_count: n === 1 ? 1 : 12, context_tokens: 84_000, ...over });
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
import { HandoverDialog } from "./HandoverDialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement;
const onDone = vi.fn(), onCancel = vi.fn();
const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: `Tab ${id}`, projectPath: "C:\\p\\shop", agent: "claude", sessionId: `s-${id}`, ...over });
const works = tab("works"), lead = tab("lead"), open = tab("open"), other = tab("other", { projectPath: "C:\\p\\x" });
beforeEach(async () => {
  invoke.mockResolvedValue([session("s-works", 0), session("s-open", 1), session("cur", 2, { agent: "cursor" }), ...[3, 4, 5, 6, 7, 8].map(n => session(`old${n}`, n))]);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host); vi.clearAllMocks();
  await act(async () => { root.render(<HandoverDialog members={[{ tab: works, name: "Shop" }]} leader={lead} tabs={[works, lead, open, other]} onDone={onDone} onCancel={onCancel} />); });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });
const rows = () => [...host.querySelectorAll<HTMLElement>("label.team-source")];
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });

test("the older chats of each project are offered with their age and size", async () => {
  expect(host.textContent).toContain("In the team: Tab works");
  expect(rows().map(r => r.querySelector("span")!.textContent)).toEqual(["Tab open", "Chat old3", "Chat old4", "Chat old5", "Chat old6", "Chat old7"]);
  expect(rows()[0].querySelector("small")!.textContent).toBe("open, 1d ago, 1 prompt, 84k tokens");
  await click([...host.querySelectorAll("button")].find(b => b.textContent === "Show 1 more")!);
  expect(rows()).toHaveLength(7);
});
test("the user's words and the chosen chats go to the orchestrator", async () => {
  const area = host.querySelector("textarea")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "all of it"); area.dispatchEvent(new Event("input", { bubbles: true })); });
  await click(rows()[0].querySelector("input")!); await click(rows()[2].querySelector("input")!); await click(rows()[3].querySelector("input")!); await click(rows()[3].querySelector("input")!);
  await click([...host.querySelectorAll("button")].find(b => b.textContent === "Start handover")!);
  const [words, sources] = onDone.mock.calls[0];
  expect(words).toBe("all of it");
  expect(sources).toEqual([expect.objectContaining({ tab: open }), { tab: undefined, session: expect.objectContaining({ id: "old4" }), last: expect.any(String) }]);
});
