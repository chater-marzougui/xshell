import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { setAppearance, useAppearance } from "../../lib/appearance";
import { Section, SettingRow, Toggle } from "../SettingsView";

export function AgentLookSettings() {
  const { agentsCanChange } = useAppearance();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const change = async (on: boolean) => {
    setError("");
    try { await invoke("set_look_skill", { on }); } catch (e) { setError(String(e)); if (on) return; }
    setAppearance({ agentsCanChange: on });
  };
  const copy = async () => {
    try {
      const guide = await invoke<string>("set_look_skill", { on: true });
      await navigator.clipboard.writeText(`To change how xshell looks, follow the instructions in "${guide}".`);
      setCopied(true);
    } catch (e) { setError(String(e)); }
  };
  return (
    <Section title="Agents">
      <SettingRow title="Let agents change the look" description={'Ask in any chat, for example: "give my projects fitting icons and colors" or "make me a sea theme". You can undo each change. Adds a skill named xshell-look to Claude Code, Codex and opencode.'}>
        <Toggle label="Let agents change the look" checked={agentsCanChange} onChange={change} />
      </SettingRow>
      {agentsCanChange && (
        <SettingRow title="Other agents" description="For an agent that doesn't know skills: paste this into its chat, then ask.">
          <button className="btn" onClick={copy}>{copied ? "Copied" : "Copy instructions"}</button>
        </SettingRow>
      )}
      {error && <div className="settings-install-error" role="alert">{error}</div>}
    </Section>
  );
}
