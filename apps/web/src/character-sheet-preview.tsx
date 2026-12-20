import { useEffect, useEffectEvent, useState } from "react";
import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { CharacterPreviewDetails } from "@open-tabletop/api-contracts/character-scores";
import { prettyOriginId } from "./sheet-format.js";

export interface CharacterCreatorRulesPreview {
  ok: boolean;
  issues: Array<{ field: string; code: string; message: string }>;
  derived?: {
    abilityScores: Record<string, number>;
    abilityModifiers: Record<string, number>;
    savingThrows: Record<string, number>;
    armorClass: number;
    hitPoints: { current: number; max: number };
    speed: number;
    proficiencyBonus: number;
    details?: CharacterPreviewDetails;
  };
}

function modifier(value: number) {
  return (value >= 0 ? "+" : "") + value;
}

function PreviewDetails({ sheet }: { sheet?: CharacterCreatorRulesPreview["derived"] }) {
  const extra = sheet?.details;
  const armor = extra?.armor;
  const actions = extra?.actions ?? [];
  const equipment = extra?.equipment ?? [];
  return <div className="creator-sheet-extra">
    <details>
      <summary tabIndex={0}>Actions and rolls</summary>
      {actions.length ? <ul className="creator-preview-list">
        {actions.map((row, index) => <li key={index}>
          <span>{row.label} <small>{row.kind === "bonusAction" ? "bonus action" : row.kind}</small></span>
          {row.formula !== "0" && <strong>{row.formula}</strong>}
        </li>)}
      </ul> : <p>Actions will appear here when available.</p>}
    </details>
    <details>
      <summary tabIndex={0}>How the stats work</summary>
      {armor && extra && sheet ? <>
        <p><b>Armor Class</b> {armor.name} {armor.base}, Dexterity {modifier(armor.dexterity)}
          {armor.shield ? ", shield " + modifier(armor.shield) : ""}
          {armor.bonus ? ", other bonuses " + modifier(armor.bonus) : ""} = {sheet.armorClass}.</p>
        <p><b>Hit Points</b> {sheet.hitPoints.max - sheet.abilityModifiers.constitution!} from class and species, Constitution {modifier(sheet.abilityModifiers.constitution!)} = {sheet.hitPoints.max}.</p>
        <p><b>Speed</b> {sheet.speed - extra.armorPenalty} ft. from species{extra.armorPenalty ? ", " + modifier(extra.armorPenalty) + " ft. from armor. Raise Strength or choose lighter gear" : ""}.</p>
        <p><b>Initiative</b> {extra.initiative}. Your ability modifier increases by one for every two points above 10.</p>
        <p><b>Saving throws</b> include +{sheet.proficiencyBonus} for each save your class grants proficiency in.</p>
        <ul className="creator-preview-list">
          {dnd5eAbilities.map((ability) => <li key={ability}>
            <span>{prettyOriginId(ability)}{sheet.savingThrows[ability] !== sheet.abilityModifiers[ability] ? " · proficient" : ""}</span>
            <strong>{modifier(sheet.savingThrows[ability]!)}</strong>
          </li>)}
        </ul>
      </> : <p>Calculation details will appear here when available.</p>}
    </details>
    <details>
      <summary tabIndex={0}>Starting gear</summary>
      {equipment.length ? <ul className="creator-preview-list">
        {equipment.map((item, index) => <li key={index}>
          <span>{item.name}{item.equipped && <small> equipped</small>}</span><strong>×{item.quantity}</strong>
        </li>)}
      </ul> : <p>{extra ? "No items in these packages." : "Equipment will appear here when available."}</p>}
    </details>
  </div>;
}

export function CharacterSheetPreview({ load, onReview, build, suggested }: {
  build: string;
  suggested: boolean;
  load(signal: AbortSignal): Promise<CharacterCreatorRulesPreview>;
  onReview(build: string, issues: string[]): void;
}) {
  const [last, setLast] = useState<{ build: string; result: CharacterCreatorRulesPreview | "error" }>();
  const result = last?.build === build ? last.result : undefined;
  const [retry, setRetry] = useState(0);
  // Key the data by rules alone. Keep open details open while adjusting
  // a score. Typing a name or changing the owner never resends choices.
  const calculate = useEffectEvent(load);
  const reviewed = useEffectEvent(onReview);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void calculate(controller.signal).then((preview) => {
        if (controller.signal.aborted) return;
        setLast({ build, result: preview });
        reviewed(build, preview.ok ? [] : preview.issues.map((issue) => issue.message));
      }).catch(() => {
        if (!controller.signal.aborted) setLast({ build, result: "error" });
      });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [build, retry]);

  // All three disclosures keep their place while the host calculates.
  // A slow preview must never shift Create out from under a pointer.
  const sheet = result && result !== "error" && result.ok ? result.derived : undefined;
  return (
    <section className="creator-note standard-array-preview authoritative-character-preview" aria-label={sheet ? suggested ? "Suggested character sheet preview" : "Authoritative character sheet preview" : undefined}>
      {sheet ? <strong>{suggested ? "Preview with suggested choices" : "Level 1 sheet preview"}</strong>
        : result === "error" ? <strong className="creator-error" role="alert">Sheet preview unavailable. <button className="ghost-button small" type="button"
          onClick={() => { setLast(undefined); setRetry((count) => count + 1); }}>Retry</button></strong>
          : result ? <strong>Review the choices below</strong>
            : <strong role="status">Calculating sheet…</strong>}
      {suggested && <p>This preview fills gaps and resolves conflicts. Choose Fill choices to apply those suggestions.</p>}
      <dl aria-hidden={!sheet}>
        <div><dt>Armor Class</dt><dd>{sheet?.armorClass ?? "—"}</dd></div>
        <div><dt>Hit Points</dt><dd>{sheet ? `${sheet.hitPoints.current}/${sheet.hitPoints.max}` : "—"}</dd></div>
        <div><dt>Speed</dt><dd>{sheet ? `${sheet.speed} ft.` : "—"}</dd></div>
        <div><dt>Proficiency</dt><dd>{sheet ? `+${sheet.proficiencyBonus}` : "—"}</dd></div>
      </dl>
      <PreviewDetails sheet={sheet} />
    </section>
  );
}
