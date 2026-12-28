import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { commandFrom, putSettings, runProjectCommand, shells, suggestions, typeWhenStarted } from "./runCommands";
import type { ProjectSettings, Tab } from "../types";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

let open = true, busy = false;
beforeEach(() => {
  vi.useFakeTimers();
  open = true; busy = false;
  invoke.mockReset().mockImplementation(async (cmd: string) => cmd === "terminal_is_open" ? open : cmd === "terminal_is_busy" ? busy : undefined);
});
afterEach(async () => { await vi.runAllTimersAsync(); shells.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const written = () => invoke.mock.calls.filter(c => c[0] === "write_terminal").map(c => [c[1].id, c[1].data]);
const tab = (id: string, over: Partial<Tab> = {}): Tab => ({ id, type: "terminal", title: "Dev", shellMode: "raw", projectPath: "C:\\My Work\\shop", runCommand: "npm run dev", ...over });
const asked = () => ({ show: vi.fn(), start: vi.fn(), create: vi.fn() });
const run = (tabs: Tab[], to = asked(), command = "npm run dev") => runProjectCommand(tabs, "c:\\my work\\shop", command, to).then(() => to);

test("scripts already saved are not suggested again", () => {
  const scripts = [{ name: "dev", command: "npm run dev" }, { name: "test", command: "npm run test" }];
  expect(suggestions(scripts, [{ id: "1", name: "Start", command: "npm run dev" }])).toEqual([scripts[1]]);
  expect(suggestions(scripts, [])).toEqual(scripts);
});

test("a command loses its line breaks, needs some text and can be its own name", () => {
  expect(commandFrom(" Serve ", "py -m http.server\r\n 8000\n", "1")).toEqual({ id: "1", name: "Serve", command: "py -m http.server 8000" });
  expect(commandFrom("  ", "a && b", "1")).toEqual({ id: "1", name: "a && b", command: "a && b" });
  expect(commandFrom("x", " \n ", "1")).toBeNull();
});

test("an entry with only commands survives saving the icon or the folders, an empty one goes", () => {
  const commands = [{ id: "1", name: "Dev", command: "npm run dev" }];
  const all: Record<string, ProjectSettings> = { a: { commands } };
  expect(putSettings(all, "a", { commands, icon: "", color: undefined, customName: undefined }).a.commands).toEqual(commands);
  expect(putSettings(all, "a", { commands, folders: undefined }).a.commands).toEqual(commands);
  expect(putSettings(all, "a", { commands: [], folders: [] })).toEqual({});
  expect(putSettings({}, "a", { colorStrength: 15 })).toEqual({ a: { colorStrength: 15 } });
  expect(putSettings({}, "a", { color: "#fff" })).toEqual({ a: { color: "#fff" } });
});

test("an entry with only a background survives", () => {
  const background = { path: "C:\\p.png", strength: 20 };
  expect(putSettings({}, "a", { background })).toEqual({ a: { background } });
  expect(putSettings({ a: { background } }, "a", { background: undefined })).toEqual({});
});

test("a command without a tab of its own opens one", async () => {
  const others = [tab("other", { runCommand: "npm run test" }), tab("elsewhere", { projectPath: "C:\\blog" }), tab("plain", { runCommand: undefined })];
  shells.set("other", "up");
  const to = await run(others);
  expect(to.create).toHaveBeenCalled();
  expect(to.show).not.toHaveBeenCalled();
});

test("an idle shell gets the command again, exactly as written", async () => {
  shells.set("t", "up");
  const command = `echo "é & b" 'c d'`;
  const to = await run([tab("t", { runCommand: command })], asked(), command);
  expect(to.show).toHaveBeenCalledWith("t");
  expect(to.create).not.toHaveBeenCalled();
  expect(written()).toEqual([["t", `\x05\x15${command}\r`]]);
});

test("a running program gets nothing typed", async () => {
  shells.set("t", "up");
  busy = true;
  const to = await run([tab("t")]);
  expect(to.show).toHaveBeenCalledWith("t");
  expect(written()).toEqual([]);
  expect(to.create).not.toHaveBeenCalled();
});

test("asking again before the command runs does not type it twice", async () => {
  shells.set("t", "up");
  await Promise.all([run([tab("t")]), run([tab("t")])]);
  await run([tab("t")]);
  expect(written()).toHaveLength(1);
  busy = true; // it runs now
  await vi.advanceTimersByTimeAsync(300);
  busy = false; // and has ended
  await run([tab("t")]);
  expect(written()).toHaveLength(2);
});

test("a command that needs no program can be asked for again after a while", async () => {
  shells.set("t", "up");
  await run([tab("t")]);
  await vi.advanceTimersByTimeAsync(11_000);
  await run([tab("t")]);
  expect(written()).toHaveLength(2);
});

test("a shell that is starting, or not opened yet, types it itself", async () => {
  for (const state of [undefined, "starting"] as const) {
    if (state) shells.set("t", state);
    const to = await run([tab("t")]);
    expect(to.start).toHaveBeenCalledWith("t");
    expect(to.show).toHaveBeenCalledWith("t");
    expect(to.create).not.toHaveBeenCalled();
  }
  expect(invoke).not.toHaveBeenCalled();
});

test("a tab whose shell has ended is left alone", async () => {
  shells.set("t", "ended");
  expect((await run([tab("t")])).create).toHaveBeenCalled();
  shells.set("t", "up");
  open = false; // Windows does not report the end
  const to = await run([tab("t")]);
  expect(to.create).toHaveBeenCalled();
  expect(to.show).not.toHaveBeenCalled();
  expect(written()).toEqual([]);
  expect(shells.get("t")).toBe("ended");
});

test("a new shell has the command typed only when the tab asks for it", async () => {
  typeWhenStarted("a", tab("a", { runOnStart: true }));
  typeWhenStarted("b", tab("b"));
  await vi.advanceTimersByTimeAsync(0);
  expect(written()).toEqual([["a", "npm run dev\r"]]);
  expect(shells.get("b")).toBe("up");
});

test("after a call that fails the next click works", async () => {
  for (const failing of ["terminal_is_open", "terminal_is_busy", "write_terminal"]) {
    shells.set("t", "up");
    invoke.mockClear();
    const good = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (cmd: string, args?: unknown) => { if (cmd === failing) throw new Error(failing); return good(cmd, args); });
    await expect(run([tab("t")])).rejects.toThrow(failing);
    invoke.mockImplementation(good);
    invoke.mockClear();
    await run([tab("t")]);
    expect(written(), failing).toHaveLength(1);
    await vi.runAllTimersAsync();
  }
});

test("a command that could not be typed into a new shell can be asked for again", async () => {
  invoke.mockRejectedValueOnce(new Error("gone"));
  typeWhenStarted("t", tab("t", { runOnStart: true }));
  await vi.advanceTimersByTimeAsync(0);
  expect(shells.get("t")).toBe("up");
});

test("half-typed text is cleared in the same write, the way each shell understands", async () => {
  // Windows: a bare Escape would be read together with the next letter as Alt+letter.
  const escape = "\x1b[27;1;27;1;0;1_";
  for (const [os, shellId, clear] of [
    ["Windows", "powershell", escape], ["Windows", "pwsh", escape], ["Windows", "cmd", escape], ["Windows", "gitbash", "\x05\x15"],
    ["Linux", "pwsh", "\x1b"], ["Linux", "bash", "\x05\x15"], ["Macintosh", "zsh", "\x05\x15"], ["Linux", "fish", "\x05\x15"],
  ]) {
    vi.stubGlobal("navigator", { userAgent: os });
    shells.set("t", "up");
    invoke.mockClear();
    await run([tab("t", { shellId })]);
    expect(written(), `${os} ${shellId}`).toEqual([["t", `${clear}npm run dev\r`]]);
    await vi.runAllTimersAsync();
  }
});
