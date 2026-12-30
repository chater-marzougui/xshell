// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
const invoke = vi.hoisted(() => vi.fn(async (_: string, __?: any): Promise<void> => {}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class { onmessage = () => {}; } }));
import { UpdateDialog } from "./UpdateDialog";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; invoke.mockClear(); });

const info = (more = {}): any => ({ currentVersion: "1.7.0", latestVersion: "1.8.0", releaseUrl: "https://x", releaseNotes: "", program: { url: "u", sha256: "s" }, ...more });
function show(i: any, working: string[] = []) {
  const host = document.body.appendChild(document.createElement("div"));
  act(() => createRoot(host).render(<UpdateDialog info={i} working={working} onDismiss={() => {}} />));
  return { host, button: (t: string) => [...host.querySelectorAll("button")].find(b => b.textContent!.includes(t)) };
}
test("one click installs, after saying which agents it stops", async () => {
  const { host, button } = show(info(), ["Checkout", "Site"]);
  expect(host.textContent).toContain("Working now: Checkout, Site.");
  await act(async () => button("Install and restart")!.click());
  expect(invoke.mock.calls.map(c => c[0])).toEqual(["install_update", "restart_updated"]);
});
test("where it can't replace itself, only the page is offered", () => {
  const { button } = show(info({ program: null }));
  expect(button("Install and restart")).toBeUndefined();
  expect(button("Open download page")).toBeTruthy();
});
test("a failure is shown", async () => {
  const { host, button } = show(info());
  invoke.mockRejectedValueOnce("The download failed: offline");
  await act(async () => button("Install and restart")!.click());
  expect(host.querySelector("[role=alert]")!.textContent).toContain("offline");
});
