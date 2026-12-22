import type { StrikeDefense, StrikeDefenseChoice, StrikeDefenseInput } from "@open-tabletop/api-contracts";
import { useId, useState } from "react";
import { slotLabel } from "./sheet-format.js";
import "./strike-defense.css";
import { t } from "./i18n.js";

type Answer = Pick<StrikeDefenseInput, "choice" | "slot">;

const choiceLabels: Record<StrikeDefenseChoice, string> = {
  shield: "Shield", deflect: "Deflect Attacks", dodge: "Uncanny Dodge", pass: "Pass",
};

export function StrikeDefenseCard({ defense, decideForPlayer, busy, stale, reply }: {
  defense: StrikeDefense;
  decideForPlayer: boolean;
  busy: boolean;
  stale?: boolean;
  reply(answer: Answer): void;
}) {
  const id = useId();
  const [choice, select] = useState<StrikeDefenseChoice>();
  const [slot, setSlot] = useState(defense.shieldSlots[0]);
  const answered = defense.choice;
  const name = defense.actorName;
  const label = "Defense for " + name;
  if (stale) return <section aria-label={label} className="strike-defense">
    <strong>{label}</strong>
    <p role="status">{t("Combat changed. The GM must reject this strike and review a new attack.")}</p>
  </section>;
  const choices: Array<[StrikeDefenseChoice, string]> = [];
  const feature = defense.shieldSlots.includes("feature");
  if (defense.shieldSlots.length) choices.push(["shield", "+5 AC until the start of your next turn. " +
    (feature ? "Choose how to pay for Shield." : "Costs a spell slot.")]);
  if (defense.uncannyDodge) choices.push(["dodge", (decideForPlayer ? "The defender can see the attacker." : "I can see the attacker.") + " Halve the attack’s damage."]);
  if (defense.deflectFormula) choices.push(["deflect", "Reduce damage by " + defense.deflectFormula + ". Resolve a redirected attack manually."]);
  choices.push(["pass", "Keep the Reaction and take the hit."]);
  const ready = !busy && choice && choices.some(([id]) => id === choice) &&
    (choice !== "shield" || (slot !== undefined && defense.shieldSlots.includes(slot)));

  const controls = <form className="strike-defense-options" onSubmit={event => {
    event.preventDefault();
    if (ready && choice && !answered) reply(choice === "shield" ? { choice, slot } : { choice });
  }}>
    <p>{t("Choose once. Only GM confirmation spends a Reaction.")}</p>
    {choices.map(([key, explanation]) => <div key={key}>
      <label>
        <input type="radio" name={id} checked={choice === key} disabled={busy}
          aria-label={choiceLabels[key]} aria-describedby={id + key} onChange={() => select(key)} />
        <span><strong>{choiceLabels[key]}</strong><small id={id + key}>{explanation}</small></span>
      </label>
      {key === "shield" && choice === key && <label className="strike-defense-slot">
        {feature ? t("Cast Shield with") : t("Shield spell slot")}
        <select value={slot} disabled={busy}
          onChange={event => setSlot(defense.shieldSlots.find(s => String(s) === event.target.value))}>
          {defense.shieldSlots.map(value => <option key={value} value={value}>{slotLabel(value)}</option>)}
        </select>
      </label>}
    </div>)}
    <button className="primary-button" type="submit" disabled={!ready}>{busy ? t("Sending…") :
      choice === "dodge" ? (decideForPlayer ? t("Defender sees attacker · Dodge") : t("I see the attacker · Dodge")) :
        decideForPlayer ? t("Record GM ruling") : t("Send defense")}</button>
  </form>;

  return <section aria-label={label} className="strike-defense">
    <strong>{label}</strong>
    {defense.summary && <p>{defense.summary}</p>}
    {answered ? <p role="status">
      <strong>{choiceLabels[answered]}{answered === "shield" && defense.slot ? " · " + slotLabel(defense.slot) : ""}</strong>
      {answered === "deflect" && defense.reduction !== undefined && " · Reduction " + defense.reduction}
      {answered !== "pass" && t(" · Uses a Reaction")}
      {t(" · Awaiting GM confirmation.")}
    </p> : decideForPlayer ? <details>
      <summary>{t("Rule for the defender")}</summary>
      <p>{t("Ask the player first. Your ruling replaces their chance to answer.")}</p>
      {controls}
    </details> : controls}
  </section>;
}
