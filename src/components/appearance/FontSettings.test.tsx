// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("@tauri-apps/plugin-store", () => ({ load: async () => ({ get: async () => undefined, set: async () => {} }) }));
vi.mock("../SettingsView", () => ({ Section: ({ title, children }: { title: string; children: React.ReactNode }) => <section><h2>{title}</h2>{children}</section> }));
import { FontSettings } from "./FontSettings";
import { getAppearance, setAppearance } from "../../lib/appearance";
import { fontStack } from "../../lib/fonts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let end = () => {};
afterEach(() => { end(); document.body.innerHTML = ""; setAppearance({ font: null }); });

function mount() {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(<FontSettings />));
  end = () => act(() => root.unmount());
  const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const row = (name: string) => radios().find(r => r.getAttribute("aria-label") === name)!;
  return { host, radios, row };
}

test("one row per font, written in that font, the chosen one checked", () => {
  const { host, radios, row } = mount();
  expect(host.querySelector("h2")!.textContent).toBe("Font");
  expect(radios().map(r => r.getAttribute("aria-label"))).toEqual(["Automatic", "JetBrains Mono", "Fira Code", "Cascadia Code", "Source Code Pro", "IBM Plex Mono", "Geist Mono", "Victor Mono", "Roboto Mono"]);
  expect(row("Automatic").checked).toBe(true);
  const fira = row("Fira Code").closest("label")!;
  expect(fira.style.fontFamily).toBe(fontStack("fira-code"));
  expect(fira.textContent).toContain("const à = 0O1lI => {}");
});

test("picking a font saves it", () => {
  const { row } = mount();
  act(() => row("Victor Mono").click());
  expect(getAppearance().font).toBe("victor-mono");
  expect(row("Victor Mono").checked).toBe(true);
  act(() => row("Automatic").click());
  expect(getAppearance().font).toBeNull();
});
