import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import { t } from "./i18n.js";
import "./monster-pilot-choice.css";

const styles: { value: MonsterPilotStyle; name: string; about: string }[] = [
  { value: "gentle", name: "Gentle", about: "For new players. Monsters hesitate and give up early. A critical hit that could drop a character counts as a normal hit." },
  { value: "fair", name: "Fair", about: "A tense fight the party wins by playing sensibly. A critical hit that could drop a character counts as a normal hit." },
  { value: "tough", name: "Tough", about: "Monsters play to win, critical hits included. Characters can fall." },
];

/** Who plays the monsters, and how hard they try. */
export function MonsterPilotChoice({ value, disabled, onChange }: { value?: MonsterPilotStyle; disabled?: boolean; onChange(style?: MonsterPilotStyle): void }) {
  return <div className="monster-pilot-choice">
    <label className="inline-check">
      <input type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.target.checked ? "fair" : undefined)} />
      <span>{t("Let the AI play the monsters")}</span>
    </label>
    {value ? <>
      <div className="segmented-control" role="radiogroup" aria-label={t("How hard the monsters fight")}>
        {styles.map((style) => <button type="button" key={style.value} role="radio" aria-checked={value === style.value} className={value === style.value ? "active" : ""} disabled={disabled}
          onClick={() => onChange(style.value)}>{t(style.name)}</button>)}
      </div>
      <small>{t(styles.find((style) => style.value === value)!.about)}</small>
    </> : <small>{t("They move, attack and speak on their own turns. You can take over at any time.")}</small>}
  </div>;
}
