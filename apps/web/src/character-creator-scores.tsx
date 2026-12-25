import { Dice5, Minus, Plus } from "lucide-react";
import { useId } from "react";
import { dnd5eAbilities, dnd5eStandardArray, type Dnd5eAbility, type Dnd5eAbilityScoreMethod } from "@open-tabletop/api-contracts/domain-types";
import { pointBuyCost, pointBuyBudget, pointBuyCosts, rolledScore } from "@open-tabletop/api-contracts/character-scores";
import type { CharacterOriginsInfo } from "./character-creator-dialog.js";
import { abilityGuides } from "./character-guide.js";
import { classPriorities, suggestScores } from "./character-recommendations.js";
import { manualScore, scoreLabels, swapCreatorScore, type ScoreChoices } from "./character-score-state.js";
import { prettyOriginId } from "./sheet-format.js";
import { t } from "./i18n.js";

export type ScoreRollError = { message: string; conflict?: boolean };

interface ScoreEditorProps {
  templateId: string;
  method: Dnd5eAbilityScoreMethod;
  choices: ScoreChoices;
  increases: Record<string, number>;
  onChange(choices: ScoreChoices): void;
  onMethod(method: Dnd5eAbilityScoreMethod): void;
  onRoll?: () => void;
  rolling: boolean;
  rollError?: ScoreRollError;
  onClearPending(): void;
  origins?: CharacterOriginsInfo;
}

function formatModifier(score: number) {
  const modifier = Math.floor((score - 10) / 2);
  return modifier >= 0 ? "+" + modifier : String(modifier);
}

export function CharacterCreatorScores(props: ScoreEditorProps) {
  const { templateId, method, choices, increases, onMethod, onChange, onRoll, rolling } = props;
  const helpId = useId();
  const pointBuy = choices["point-buy"];
  const spent = pointBuyCost(pointBuy);
  const rolled = choices.rolled;
  const conflict = props.rollError?.conflict;
  const standard = choices["standard-array"];
  const methods = Object.keys(scoreLabels) as Dnd5eAbilityScoreMethod[];
  const priority = classPriorities(templateId, props.origins)[0]!;
  function scoreControl(ability: Dnd5eAbility) {
    const label = prettyOriginId(ability);
    if (method === "manual") {
      const raw = choices.manual[ability];
      return <input type="text" inputMode="numeric" autoComplete="off" aria-label={label + " manual score"}
        aria-describedby={helpId} aria-invalid={!!raw && !manualScore(raw)} placeholder="3–18" maxLength={8} value={raw}
        onChange={(event) => onChange({ ...choices, manual: { ...choices.manual, [ability]: event.target.value } })} />;
    }
    if (method === "point-buy") {
      const score = pointBuy[ability];
      const increment = pointBuyCosts[score - 7];
      const cost = pointBuyCosts[score - 8]!;
      function adjust(delta: number) {
        onChange({ ...choices, "point-buy": { ...pointBuy, [ability]: score + delta } });
      }
      return <div className="creator-point-controls" role="group" aria-label={label + " point buy score"}>
        <button className="icon-button" type="button" aria-label={"Decrease " + label} disabled={score <= 8} onClick={() => adjust(-1)}>
          <Minus aria-hidden="true" size={14} />
        </button>
        <span>{score}</span>
        <button className="icon-button" type="button" aria-label={"Increase " + label} disabled={increment === undefined || spent + increment - cost > pointBuyBudget}
            onClick={() => adjust(1)}>
          <Plus aria-hidden="true" size={14} />
        </button>
      </div>;
    }
    if (method === "rolled") {
      if (!rolled) return;
      const values = [...new Set(rolled.scoreRoll.dice.map(rolledScore))].sort((a, b) => b - a);
      return <select aria-label={label + " rolled score"} value={rolled.abilityScores[ability]} disabled={rolling}
        onChange={(event) => onChange({ ...choices, rolled: { ...rolled, abilityScores: swapCreatorScore(rolled.abilityScores, ability, Number(event.target.value)) } })}>
        {values.map((score) => <option key={score} value={score}>{score}</option>)}
      </select>;
    }
    return <select aria-label={t("{0} standard array score", label)} value={standard[ability]}
      onChange={(event) => onChange({ ...choices, "standard-array": swapCreatorScore(standard, ability, Number(event.target.value)) })}>
      {dnd5eStandardArray.map((score) => <option key={score} value={score}>{score}</option>)}
    </select>;
  }

  return <fieldset className="creator-skill-choices creator-scores">
    <legend>{t("Ability scores")}</legend>
    <div className="creator-score-methods" role="group" aria-label={t("Ability score method")}>
      {methods.map((id) => <button type="button" key={id} className="ghost-button" aria-pressed={id === method}
        disabled={rolling} onClick={() => onMethod(id)}>{scoreLabels[id]}</button>)}
    </div>
    <p className="creator-note" id={helpId}>
      {method === "standard-array" && t("Use each score once. Choosing a used score swaps the two abilities.")}
      {method === "manual" && t("Enter six whole numbers from 3 to 18 before background increases. Use this for dice rolled at your table.")}
      {method === "point-buy" && t("Start at 8. Each increase costs 1 point up to 13, then 2 points up to 15. Lower another score to free points.")}
      {method === "rolled" && t("Roll 4d6 six times and drop the lowest die in each group. Each set posts one private roll to Chat, visible to you and chat moderators.")}
    </p>
    {method === "rolled" && <>
      <div className="creator-score-commands">
        {!onRoll && <p className="creator-note">{t("Your seat cannot roll dice. Choose another method.")}</p>}
        {onRoll && !conflict && <button className="ghost-button" type="button" disabled={rolling} onClick={onRoll}>
          <Dice5 aria-hidden="true" size={16} /> {rolling ? t("Rolling…") : choices.pendingRollKey ? t("Retry score roll") : rolled ? t("Roll again") : t("Roll six scores")}
        </button>}
        {choices.pendingRollKey && !rolling && (rolled || conflict) &&
          <button className="ghost-button" type="button" onClick={props.onClearPending}>
            {rolled ? t("Keep previous scores") : t("Clear pending roll")}
          </button>}
        {rolled && <details>
          <summary tabIndex={0}>{t("Show the dice")}</summary>
          <ol aria-label={t("Ability score dice")}>
            {rolled.scoreRoll.dice.map((group, index) => {
              const dropped = group.indexOf(Math.min(...group));
              return <li key={index}>{group.map((face, i) =>
                i === dropped ? <s key={i} aria-label={face + " dropped"}>{face}</s> : <span key={i}>{face}</span>
              )}<strong> = {rolledScore(group)}</strong></li>;
            })}
          </ol>
        </details>}
      </div>
      {!rolling && !conflict && choices.pendingRollKey && onRoll &&
        <p className="creator-note" role="status">{t("Retry to recover the same request. If it never reached the table, this rolls once.")}</p>}
      {props.rollError && <p className="creator-error" role="alert">{props.rollError.message}</p>}
      {rolled && <p className="creator-note" role="status">{choices.pendingRollKey ? t("Previous scores") : t("Kept scores")} {rolled.scoreRoll.dice.map(rolledScore).join(", ")}. Reassigning swaps two scores.</p>}
    </>}
    {method === "point-buy" && <div className="creator-budget">
      <meter min="0" max={pointBuyBudget} value={spent} aria-label={t("Points spent")} />
      <strong role="status">{t("{0} of {1} points left", pointBuyBudget - spent, pointBuyBudget)}</strong>
    </div>}
    {(method !== "rolled" || rolled) && <>
      <div className="creator-score-grid">
        {dnd5eAbilities.map((ability) => {
          const base = method === "manual" ? manualScore(choices.manual[ability]) :
            method === "rolled" ? rolled?.abilityScores[ability] : choices[method][ability];
          const boost = increases[ability] ?? 0;
          const final = base === undefined ? undefined : base + boost;
          return <div key={ability} className="creator-score-cell">
            <strong>{t(prettyOriginId(ability))}{ability === priority && <em>{t("Key")}</em>}</strong>
            <small>{abilityGuides[ability]}</small>
            {scoreControl(ability)}
            <span className="creator-score-total">{final === undefined ? t("Enter 3–18") : <>{boost ? "+" + boost + " → " : ""}<b>{final}</b> ({formatModifier(final)})</>}</span>
          </div>;
        })}
      </div>
      <div className="creator-score-commands">
        <p className="creator-note">{t("Totals include background increases. {0} is a strong fit for this class.", prettyOriginId(priority))}</p>
        {method !== "manual" && <button type="button" className="ghost-button small" disabled={rolling} onClick={() => {
          if (method === "rolled" && rolled) onChange({ ...choices, rolled: { ...rolled, abilityScores: suggestScores(templateId, rolled.scoreRoll.dice.map(rolledScore), props.origins) } });
          else onChange({ ...choices, [method]: suggestScores(templateId, undefined, props.origins) });
        }}>{t("Use suggested scores")}</button>}
      </div>
    </>}
  </fieldset>;
}
