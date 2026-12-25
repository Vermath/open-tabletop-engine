import { Dices } from "lucide-react";
import { actorActionDiceFormula, type ActorActionOption, type ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { actorCoreStatisticRoll, type ActorCoreStatisticRoll } from "./actor-sheet-model.js";
import { t } from "./i18n.js";

interface SourcedD20Roll extends Partial<Omit<ActorCoreStatisticRoll, "d20Mode">> {
  d20Mode?: string;
}

export function sourcedD20Mode(roll: SourcedD20Roll | undefined) {
  if (roll?.automaticFailure) return "automatic";
  if (roll?.d20Mode === "advantage" || roll?.d20Mode === "disadvantage") return roll.d20Mode;
  if (roll?.advantageSources?.length && roll.disadvantageSources?.length) return "canceled";
  return roll?.conditionPenalty ? "penalty" : undefined;
}

export function sourcedD20Description(roll: SourcedD20Roll | undefined): string {
  const advantage = roll?.advantageSources ?? [];
  const disadvantage = roll?.disadvantageSources ?? [];
  const mode = sourcedD20Mode(roll);
  if (mode === "automatic") {
    return "Automatic failure" + (roll?.conditionSources?.length ? " · " + roll.conditionSources.join(", ") : "");
  }
  const sources = mode === "advantage" ? "Advantage" + (advantage.length ? " from " + advantage.join(", ") : "")
    : mode === "disadvantage" ? "Disadvantage" + (disadvantage.length ? " from " + disadvantage.join(", ") : "")
    : mode === "canceled" ? "Advantage from " + advantage.join(", ") + " and Disadvantage from " + disadvantage.join(", ") + " cancel"
    : "";
  return [sources, roll?.conditionPenalty ? "Condition penalty " + roll.conditionPenalty : ""].filter(Boolean).join(" · ");
}

export function sourcedD20ButtonLabel(roll: SourcedD20Roll, label: string): string {
  const mode = sourcedD20Mode(roll);
  const suffix = mode === "automatic" ? "Auto-fail"
    : mode === "advantage" ? "Advantage" : mode === "disadvantage" ? "Disadvantage"
    : mode === "canceled" ? "Canceled" : mode === "penalty" ? "Penalty" : "";
  return suffix ? label + " · " + suffix : label;
}

export function statisticRollName(label: string, roll: ActorCoreStatisticRoll): string {
  const reason = sourcedD20Description(roll);
  if (roll.automaticFailure) return "Post " + label + " · " + reason;
  return "Roll " + label + " " + roll.formula + (reason ? "; " + reason : "");
}

export function StatisticRollButton({ roll, label, short, canRoll, onRoll }: {
  roll: ActorCoreStatisticRoll;
  label: string;
  short?: string;
  canRoll: boolean;
  onRoll(rollId: string): void;
}) {
  const name = statisticRollName(label, roll);
  const mode = sourcedD20Mode(roll);
  // Only shorten a plain d20. Keep extra dice and conditional roll modes visible.
  const modifier = short && !mode ? /^1d20([+-]\d+)?$/i.exec(roll.formula) : null;
  return <button type="button" className="ghost-button small" title={name} aria-label={name}
    data-roll-mode={mode} data-full-formula={short && !modifier && !roll.automaticFailure ? true : undefined}
    disabled={!canRoll} onClick={() => onRoll(roll.rollId)}>
    {!short && <Dices size={14} aria-hidden="true" />}
    {sourcedD20ButtonLabel(roll, short ?? roll.formula)}
    {short && !roll.automaticFailure && <strong>{modifier ? modifier[1] ?? "+0" : roll.formula}</strong>}
  </button>;
}

export function StatisticRollReason({ rolls }: { rolls: Array<SourcedD20Roll | undefined> }) {
  const reasons = [...new Set(rolls.map(sourcedD20Description).filter(Boolean))];
  return reasons.length ? <small className="actor-roll-reason">{reasons.join(" · ")}</small> : null;
}

/** A blank target formula is a privacy boundary. The actor's own sheet can
 * still show the base roll, which may differ from the final action. */
export function ActionRollPreview({ roll, sheet }: { roll: SourcedD20Roll; sheet?: ActorSheetQuickRoll }) {
  const formula = roll.formula || (sheet?.id === roll.rollId ? sheet?.formula : undefined);
  const note = roll.formula ? sourcedD20Description(roll) : "Target-specific roll hidden";
  return <>
    {formula && <div className="actor-preview-roll">
      <span>{roll.formula ? t("Roll preview") : t("Sheet formula")}</span>
      <strong>{formula === "0" ? t("No dice") : formula}</strong>
    </div>}
    {note && <small>{note}</small>}
  </>;
}

/** Prefer the exact target preview over the actor's sheet, and the sheet over
 * a local equipment description. Never let display text change the roll ID. */
export function actionRollDisplay(
  option: ActorActionOption, quickRoll?: ActorSheetQuickRoll, preview?: SourcedD20Roll
): ActorActionOption {
  const sheet = quickRoll?.id === option.rollId ? actorCoreStatisticRoll(quickRoll) : undefined;
  const current = preview?.rollId === option.rollId ? preview : undefined;
  const formula = current?.formula || sheet?.formula;
  if (!formula) return option;
  // A critical preview can supersede the split on the base sheet. Use the
  // exact roll until the host returns the revised components in final review.
  if (option.splitFormula && formula !== option.splitFormula) {
    return { ...option, splitFormula: formula, description: option.label + ": " + formula };
  }
  const local = actorActionDiceFormula(option);
  const description = local ? option.description.replace(local, () => formula)
    : option.rollId === "feature-lay-on-hands-healing" ? option.description.replace(/\d+/, () => formula)
    : option.description;
  const reason = sourcedD20Description(current?.d20Mode ? { ...current, conditionPenalty: sheet?.conditionPenalty } : sheet);
  return { ...option, description: reason ? description + " · " + reason : description };
}
