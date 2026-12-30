// The plugin that tells xshell what opencode is doing (src-tauri/src/opencode-status.js).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "oc-"));
let send: (type: string, properties: object) => Promise<void>;
const now = () => JSON.parse(readFileSync(join(dir, `${process.pid}.json`), "utf8"));
beforeAll(async () => {
  process.env.XSHELL_LIVE_DIR = dir;
  const { XshellStatus } = await import(/* @vite-ignore */ "../../src-tauri/src/opencode-status.js" as string);
  const plugin = await XshellStatus({ directory: "C:\\p" });
  send = (type, properties) => plugin.event({ event: { type, properties } });
});
afterAll(() => { delete process.env.XSHELL_LIVE_DIR; rmSync(dir, { recursive: true, force: true }); });

test("it is ready before the first message, and names its chat as soon as there is one", async () => {
  expect(now()).toMatchObject({ status: "idle", sessionId: "", cwd: "C:\\p" });
  await send("session.created", { sessionID: "main", info: { id: "main" } });
  expect(now()).toMatchObject({ status: "idle", sessionId: "main" });
  await send("session.status", { sessionID: "main", status: { type: "busy" } });
  expect(now()).toMatchObject({ status: "busy", sessionId: "main" });
});
test("a subagent keeps it busy but is not its chat", async () => {
  await send("session.created", { sessionID: "sub", info: { id: "sub", parentID: "main" } });
  await send("session.status", { sessionID: "sub", status: { type: "busy" } });
  await send("session.status", { sessionID: "main", status: { type: "idle" } });
  expect(now()).toMatchObject({ status: "busy", sessionId: "main" });
  await send("permission.asked", { id: "p", sessionID: "sub" });
  expect(now()).toMatchObject({ status: "waiting", sessionId: "main" });
  await send("permission.replied", { requestID: "p", sessionID: "sub" });
  await send("session.status", { sessionID: "sub", status: { type: "idle" } });
  expect(now()).toMatchObject({ status: "idle", sessionId: "main" });
});
test("another chat in the same window is followed", async () => {
  await send("session.status", { sessionID: "next", status: { type: "busy" } });
  await send("session.status", { sessionID: "next", status: { type: "idle" } });
  expect(now()).toMatchObject({ status: "idle", sessionId: "next" });
});
