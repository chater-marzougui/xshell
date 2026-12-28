import "../../styles/projects.css";
import { setAppearance, useAppearance } from "../../lib/appearance";
import { STRENGTH } from "../../lib/projectColor";
import { Section, SettingRow, Toggle } from "../SettingsView";

export function ProjectSettings() {
  const { projectLine, projectStrength } = useAppearance();
  return (
    <Section title="Projects">
      <SettingRow title="Project color on tabs" description="A thin line on each tab, so tabs of one project are easy to spot.">
        <Toggle label="Project color on tabs" checked={projectLine} onChange={(on) => setAppearance({ projectLine: on })} />
      </SettingRow>
      <SettingRow title="Strength of project colors" description="On tabs and on project icons.">
        <span className="project-strength">
          Softer
          <input type="range" aria-label="Strength of project colors" aria-valuetext={`${projectStrength}%`} min={STRENGTH.min} max={STRENGTH.max} step={5} value={projectStrength} onChange={e => setAppearance({ projectStrength: Number(e.target.value) })} />
          Stronger
        </span>
      </SettingRow>
    </Section>
  );
}
