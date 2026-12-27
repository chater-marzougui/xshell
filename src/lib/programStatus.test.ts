// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { createTerminal } from "./createTerminal";
import { trackProgramStatus } from "./programStatus";

async function run(...output: string[]) {
  const term = createTerminal({ allowProposedApi: true }, () => {});
  const states = vi.fn(), sent: string[] = [];
  term.onData(d => sent.push(d));
  trackProgramStatus(term, states);
  for (const o of output) await new Promise<void>(r => term.write(o, r));
  return { states: states.mock.calls.map(c => c[0]), sent };
}
const osc = (s: string) => `\x1b]7501;${s}\x1b\\`;

test("programs asking for support get the standard answer", async () => {
  expect((await run(osc("?"))).sent).toEqual(["\x1b]7501;?\x1b\\"]);
});
test("a Codex turn: working, asking, working, done", async () => {
  const { states, sent } = await run(osc("state=idle:app=codex"), osc("state=working:app=codex"), osc("state=blocked:app=codex:kind=permission"), osc("state=working:app=codex"), osc("state=done:app=codex"));
  expect(states).toEqual(["idle", "busy", "waiting", "busy", "idle"]);
  expect(sent).toEqual([]);
});
test("repeated reports are one change", async () => {
  expect((await run(osc("state=working:progress=1"), osc("state=working:progress=2"))).states).toEqual(["busy"]);
});
test("one of several parts asking wins, then one still working", async () => {
  const { states } = await run(osc("state=working"), osc("state=blocked:id=a/b"), osc("state=clear:id=a"), osc("state=done:id=c"));
  expect(states).toEqual(["busy", "waiting", "busy"]);
});
test("clear without an id forgets everything", async () => {
  expect((await run(osc("state=working:id=a"), osc("state=clear"))).states).toEqual(["busy", undefined]);
});
test("a new shell prompt or a reset ends work that never reported its end", async () => {
  expect((await run(osc("state=working"), "\x1b]133;A\x07")).states).toEqual(["busy", undefined]);
  expect((await run(osc("state=working"), "\x1bc")).states).toEqual(["busy", undefined]);
});
test("unknown states and broken ids are ignored", async () => {
  expect((await run(osc("state=flying"), osc("app=x"), osc("state=working:id=a//b"))).states).toEqual([]);
});
