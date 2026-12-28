import { setAppearance, useAppearance } from "../../lib/appearance";
import { Section, SettingRow, Toggle } from "../SettingsView";

export function ProjectSettings() {
  const { projectLine } = useAppearance();
  return (
    <Section title="Projects">
      <SettingRow title="Project color on tabs" description="A thin line on each tab, so tabs of one project are easy to spot.">
        <Toggle label="Project color on tabs" checked={projectLine} onChange={(on) => setAppearance({ projectLine: on })} />
      </SettingRow>
    </Section>
  );
}
