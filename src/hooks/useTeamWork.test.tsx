// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Tab } from "../types";

const io = vi.hoisted(() => ({ requests: [] as any[], answers: [] as any[], said: "Done" as string | null, busy: false, saved: undefined as any, slow: 0, files: {} as Record<string, any[]>, typed: null as string | null }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string, a: any) => {
  if (cmd === "take_team_requests") return io.requests.splice(0);
  if (cmd === "answer_team_request") { io.answers.push(a); return; }
  if (cmd === "last_words") { if (io.slow) await new Promise(r => setTimeout(r, io.slow)); return io.said; }
  if (cmd === "get_git_status") return { ahead: 0, files: io.files[a.cwd] ?? [] };
  if (cmd === "last_prompt") return io.typed;
  if (cmd === "terminal_is_busy") return io.busy;
} }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async (k: string) => io.saved?.[k], set: async (k: string, v: any) => { io.saved = { ...io.saved, [k]: v }; } }) }));
const p = vi.hoisted(() => ({ open: new Set<string>(), unsent: new Set<string>(), deaf: new Set<string>(), sent: [] as [string, string][], talk: (_: string, _text?: string) => {} }));
vi.mock("../lib/prompting", () => ({
  isOpen: (id: string) => p.open.has(id), acceptsText: (id: string) => !p.deaf.has(id), hasUnsent: (id: string) => p.unsent.has(id),
  sendPrompt: async (id: string, text: string, anyway = false) => { if (p.unsent.has(id) && !anyway) return "unsent"; p.sent.push([id, text]); return "sent"; },
  onTalk: (l: any) => { p.talk = l; return () => {}; },
}));
import { useTeamWork } from "./useTeamWork";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: id, projectPath: `C:\\p\\${id}`, projectName: id, agent: "claude", sessionId: `s-${id}`, bundleId: "x", ...over });
let root: Root, got: ReturnType<typeof useTeamWork>, state: any;
const replace = vi.fn((id: string, _keep: boolean): string | null => {
  const next = `${id}+`;
  state = { ...state, tabs: state.tabs.map((t: Tab) => t.id === id ? { ...t, id: next } : t) };
  p.open.add(next);
  return next;
});
function Probe(props: any) { got = useTeamWork({ ready: true, bundles: [{ id: "x", name: "acme", color: "", team: {} }], projects: {}, unsaved: () => false, replace, ...props }); return null; }
const show = (more: any = {}) => { state = { ...state, ...more }; return act(async () => { root.render(<Probe {...state} />); }); };
const later = async (ms = 600) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); await show(); };
const ask = async (command: string, agent = "", text = "", from = "lead") => { io.requests.push({ tab: from, id: "r", command, agent, text }); await later(); return io.answers[io.answers.length - 1]; };
const ready = new Set(["lead", "shop", "site", "shop+"]);
beforeEach(async () => {
  vi.useFakeTimers(); Object.assign(io, { requests: [], answers: [], said: "Done", busy: false, saved: undefined, slow: 0, files: {}, typed: null });
  p.open = new Set(["lead", "shop", "site"]); p.unsent.clear(); p.sent = []; replace.mockClear();
  state = { tabs: [tab("lead", { leads: true }), tab("shop"), tab("site")], tabStatus: {}, reporting: ready };
  root = createRoot(document.createElement("div"));
  await show(); await later(); // introduces the leader
});
afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); });
const last = () => p.sent[p.sent.length - 1];
const settled = async () => { await show({ tabStatus: { lead: "working" } }); await show({ tabStatus: {} }); p.sent = []; };

test("the leader is told once what it is, also in its next chat", async () => {
  expect(p.sent).toEqual([["lead", expect.stringContaining("xshell-team help")]]);
  await settled(); await later(30_000);
  expect(p.sent).toEqual([]);
  await show({ tabs: [tab("lead", { leads: true, sessionId: "next" }), tab("shop")] }); await later();
  expect(p.sent).toHaveLength(1);
});
test("a prompt goes to the agent and its answer comes back", async () => {
  await settled();
  expect((await ask("send", "shop", "fix it")).text).toMatch(/^Sent to shop/);
  expect(p.sent).toEqual([["shop", expect.stringMatching(/did not type it.*fix it/s)]]);
  await show({ tabStatus: { shop: "working" } }); await later();
  await show({ tabStatus: { shop: "done" } }); await later(); await later();
  expect(p.sent[1]).toEqual(["lead", expect.stringContaining('<answer from="shop">\nDone\n</answer>')]);
  expect(got.work.x.reports).toEqual([]);
});
test("answers wait for a leader that works or has unsent text, and come together", async () => {
  await settled();
  await ask("send", "shop", "a"); await ask("send", "site", "b");
  await show({ tabStatus: { lead: "working", shop: "working", site: "working" } });
  await show({ tabStatus: { lead: "working" } }); await later();
  expect(p.sent.filter(s => s[0] === "lead")).toEqual([]);
  p.unsent.add("lead"); await show({ tabStatus: {} }); await later();
  expect(p.sent.filter(s => s[0] === "lead")).toEqual([]);
  expect(got.holds.x.why).toMatch(/unsent text/);
  p.unsent.clear(); await later();
  const [only, ...more] = p.sent.filter(s => s[0] === "lead");
  expect(more).toEqual([]);
  expect(only[1].match(/<answer/g)).toHaveLength(2);
});
test("the next prompt waits until the answer to the one before was read", async () => {
  await settled(); io.slow = 900;
  await ask("send", "shop", "one"); await ask("send", "shop", "two");
  expect(p.sent).toHaveLength(1); // not seen working yet, but it will be
  await show({ tabStatus: { shop: "working" } }); await show({ tabStatus: {} }); await later(600);
  expect(p.sent).toHaveLength(1);
  await later(600); await later(600);
  expect(p.sent.filter(s => s[0] === "shop").map(s => s[1].slice(-3))).toEqual(["one", "two"]);
  expect(p.sent.filter(s => s[0] === "lead")).toHaveLength(1);
});
test("a turn too short to be seen is answered too", async () => {
  await settled(); const { heard } = got; await ask("send", "shop", "quick"); await later(5500); await later();
  expect(got.heard).toBeGreaterThan(heard);
  expect(last()).toEqual(["lead", expect.stringContaining("Done")]);
});
test("what the user asked themselves is only a note, that comes with the next answer", async () => {
  await settled(); await ask("send", "shop", "a");
  act(() => p.talk("shop"));
  await show({ tabStatus: { shop: "working" } }); await show({ tabStatus: {} }); await later(); await later();
  expect(p.sent.filter(s => s[0] === "lead")).toEqual([]);
  await ask("send", "site", "b");
  await show({ tabStatus: { site: "working" } }); await show({ tabStatus: {} }); await later(); await later();
  expect(last()![1]).toMatch(/<answer from="site">.*Also:\n- shop: the user talked/s);
});
test("the user approves, overrules or drops held prompts, and pauses the team", async () => {
  await settled(); act(() => got.set("x", { ask: true }));
  expect((await ask("send", "shop", "a")).text).toMatch(/^Held/);
  await later(5000);
  expect(p.sent).toEqual([]);
  const id = got.work.x.out[0].id;
  expect(got.holds[id]).toEqual({ why: "Waits for your OK", now: true });
  act(() => got.release("x", id)); await later();
  expect(p.sent).toHaveLength(1);
  act(() => got.set("x", { ask: false, paused: true })); await ask("send", "site", "b"); await later();
  expect(p.sent).toHaveLength(1);
  act(() => got.drop("x", got.work.x.out[0].id));
  expect(got.work.x.out).toEqual([]);
  await later();
  expect(p.sent).toHaveLength(1); // reports wait too
  act(() => got.set("x", { paused: false })); await later();
  expect(last()![1]).toContain("did not want this prompt sent");
});
test("a new conversation gets a new tab, then its prompt", async () => {
  await settled(); await ask("new", "shop", "start"); await later();
  expect(replace).toHaveBeenCalledWith("shop", false);
  expect(p.sent).toEqual([["shop+", expect.stringContaining("start")]]);
});
test("agents are started for a prompt, once the leader runs", async () => {
  await settled(); p.open.delete("shop");
  await show({ reporting: new Set(["lead", "site"]) }); // nor does the new tab get going
  await ask("send", "shop", "a"); await later(6000);
  expect(replace.mock.calls).toEqual([["shop", true]]);
  p.open.delete("shop+"); await later(20_000);
  expect(replace).toHaveBeenCalledTimes(1); // not over and over when it can't start
});
test("only the leader is answered, and only about its team", async () => {
  await settled();
  expect(await ask("send", "site", "x", "shop")).toMatchObject({ tab: "shop", ok: false });
  expect(p.sent).toEqual([]);
  await show({ tabs: [...state.tabs, tab("other", { bundleId: "y" })] });
  expect((await ask("send", "other", "x")).ok).toBe(false);
});
test("what waits is still there after a restart", async () => {
  await settled(); act(() => got.set("x", { paused: true })); await ask("send", "shop", "a"); await later();
  act(() => root.unmount()); root = createRoot(document.createElement("div"));
  await show(); await later();
  expect(got.work.x.out).toHaveLength(1);
  act(() => got.set("x", { paused: false })); await later();
  expect(p.sent).toEqual([["shop", expect.stringContaining("a")]]);
});
test("after a restart nothing starts or is sent before the leader runs", async () => {
  await settled(); act(() => got.set("x", { paused: true })); await ask("send", "shop", "a"); await ask("send", "site", "b");
  p.open.delete("shop");
  await show({ reporting: new Set(["site"]) });
  act(() => got.set("x", { paused: false })); await later(20_000);
  expect(p.sent).toEqual([]);
  expect(replace).not.toHaveBeenCalled();
  await show({ reporting: new Set(["site", "lead"]) }); await later(); await later(6000);
  expect(p.sent.filter(s => s[0] !== "lead")).toEqual([["site", expect.anything()]]);
  expect(replace).toHaveBeenCalledTimes(1);
});
test("with an answer the leader hears who waits for the user", async () => {
  await settled(); await ask("send", "shop", "a"); await ask("send", "site", "b");
  await show({ tabStatus: { shop: "working", site: "waiting" } }); await later();
  expect(p.sent.filter(s => s[0] === "lead")).toEqual([]); // nothing it could do about it
  await show({ tabStatus: { site: "waiting" } }); await later(); await later();
  expect(last()[1]).toMatch(/<answer from="shop">.*- site: it waits for the user to answer a question/s);
});
test("the handover: questions only, a warning when a project changes, then the leader takes over", async () => {
  await settled();
  await act(async () => { await got.handover("x", "all of it"); });
  await later();
  expect(p.sent).toEqual([["lead", expect.stringMatching(/<user>\nall of it\n<\/user>.*team-notes-acme\.md/s)]]);
  await settled();
  await ask("send", "shop", "state?");
  expect(last()[1]).toMatch(/Change nothing/);
  io.files["C:\\p\\shop"] = [{ path: "new/", status: "?" }];
  io.files["C:\\p\\site"] = [{ path: ".agents/", status: "?" }, { path: ".agents/team-notes-acme.md", status: "?" }]; // ours
  await show({ tabStatus: { shop: "working" } }); await show({ tabStatus: {} }); await later(); await later();
  expect(got.work.x.handover!.changed).toEqual(["C:\\p\\shop"]);
  await settled();
  act(() => got.endHandover("x", true)); await later();
  expect(p.sent).toEqual([["lead", expect.stringContaining('pressed "Take over"')]]);
  await settled(); await ask("send", "shop", "fix it");
  expect(last()[1]).not.toMatch(/Change nothing/);
});
test("a leader in a new chat hears about the notes, and about a handover that is not done", async () => {
  await settled();
  await act(async () => { await got.handover("x", "all of it"); }); await later(); await settled();
  await show({ tabs: [tab("lead", { leads: true, sessionId: "next" }), tab("shop")] }); await later();
  expect(p.sent).toHaveLength(1);
  expect(last()[1]).toMatch(/xshell-team help.*team-notes-acme.*<user>/s);
});
const flow = () => (got.messages.x ?? []).map(m => `${m.from}>${m.to}: ${m.text}`);
test("who said what to whom is kept", async () => {
  await settled();
  const start = flow().length;
  await ask("send", "shop", "fix it");
  io.said = "Wants to use Bash: ls"; await show({ tabStatus: { shop: "waiting" } }); await later();
  io.said = "Fixed";
  await show({ tabStatus: { shop: "working" } }); await show({ tabStatus: {} }); await later(); await later();
  expect(flow().slice(start, start + 3)).toEqual(["lead>shop: fix it", "shop>you: Wants to use Bash: ls", "shop>lead: Fixed"]);
});
test("what the user writes is there too, also when typed in a tab", async () => {
  await settled(); await later(6000);
  const start = flow().length;
  act(() => p.talk("shop", "from the panel"));
  io.said = "One"; await show({ tabStatus: { shop: "working" } }); await show({ tabStatus: {} }); await later();
  act(() => p.talk("lead"));
  expect(flow()[flow().length - 1]).toBe("you>lead: ");
  io.said = "Two"; io.typed = "typed there"; await show({ tabStatus: { lead: "working" } }); await show({ tabStatus: {} }); await later();
  expect(flow().slice(start)).toEqual(["you>shop: from the panel", "shop>you: One", "you>lead: typed there", "lead>you: Two"]);
});
test("messages survive a restart, and go with their team", async () => {
  await settled(); await ask("send", "shop", "a"); await later();
  act(() => root.unmount()); root = createRoot(document.createElement("div"));
  await show(); await later();
  expect(flow()).toContain("lead>shop: a");
  await show({ bundles: [{ id: "y", name: "other", color: "", team: {} }], tabs: [tab("z", { bundleId: "y", leads: true })] }); await later();
  expect(got.messages.x).toBeUndefined();
});
test("a leader without a chat yet is introduced once, not again when it gets one", async () => {
  const oc = (sessionId?: string) => tab("oc", { leads: true, agent: "opencode", sessionId });
  await show({ tabs: [oc(), tab("shop")], reporting: new Set(["oc", "shop"]) }); p.sent = []; await later();
  expect(p.sent.map(s => s[0])).toEqual(["oc"]);
  await show({ tabStatus: { oc: "working" } }); await show({ tabStatus: {}, tabs: [oc("ses_1"), tab("shop")] }); await later(); await later(9000);
  expect(p.sent).toHaveLength(1);
  await show({ tabs: [oc("ses_2"), tab("shop")] }); await later();
  expect(p.sent).toHaveLength(2);
});
test("nothing is typed into opencode before its screen listens", async () => {
  p.deaf.add("oc");
  await show({ tabs: [tab("oc", { leads: true, agent: "opencode", sessionId: undefined }), tab("shop")], reporting: new Set(["oc", "shop"]) }); p.sent = []; await later(3000);
  expect(p.sent).toEqual([]);
  p.deaf.clear(); await later();
  expect(p.sent).toHaveLength(1);
});
