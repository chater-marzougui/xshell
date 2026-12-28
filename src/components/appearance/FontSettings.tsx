import { Section } from "../SettingsView";
import { setAppearance, useAppearance } from "../../lib/appearance";
import { availableFonts, fontStack } from "../../lib/fonts";

const SAMPLE = "const à = 0O1lI => {}";

export function FontSettings() {
  const { font } = useAppearance();
  const fonts = [{ id: null as string | null, name: "Automatic" }, ...availableFonts()];
  const current = fonts.some(f => f.id === font) ? font : null;
  return (
    <Section title="Font" description="For terminals and code. Automatic uses a Nerd Font if you have one, else JetBrains Mono.">
      <div role="radiogroup" aria-label="Font">
        {fonts.map(({ id, name }) => (
          <label key={name} className="font-row" style={{ fontFamily: fontStack(id) }}>
            <input type="radio" name="font" aria-label={name} checked={current === id} onChange={() => setAppearance({ font: id })} />
            <span className="font-row-name">{name}</span>
            <span className="font-row-sample" aria-hidden="true">{SAMPLE}</span>
          </label>
        ))}
      </div>
    </Section>
  );
}
