import type { Actor, Combat, Item } from "@open-tabletop/core";
import { dndStrikeDamage } from "@open-tabletop/api-contracts/dnd-gear";
import { actionPreviewContinuationMetadata } from "./action-preview-state.js";
import { recordValue } from "./sheet-format.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";

/** Only a canonical attack with matching primary damage and one named target
 * can take the place of the ordinary effect toggle. The server checks again. */
export function weaponStrikeOption(
  actor: Actor | undefined, target: Actor | undefined, combat: Combat | undefined,
  attack: ActorSheetQuickRoll | undefined, items: Item[], actions?: ActorSheetQuickRoll[],
) {
  if (!actor || !target || actor.id === target.id || actor.systemId !== "dnd-5e-srd" || target.systemId !== actor.systemId ||
      !attack || !combat?.active ||
      ![actor, target].every((row) => combat.combatants.some((turn) => turn.actorId === row.id))) return;
  const pair = dndStrikeDamage(actor.id, attack, items, actions ?? []);
  if (!pair) return;
  return {
    scope: JSON.stringify([combat.id, combat.round, combat.turnIndex, actor.id, target.id, attack.id, pair.damage.formula, pair.type]),
    damage: pair.damage,
    label: pair.damage.formula + " " + pair.type,
  };
}

/** Only display a comparison supplied to this viewer, even when the primary roll is visible. */
export function savageAttackerReceipt(value: unknown) {
  const metadata = recordValue(recordValue(recordValue(value).action).metadata);
  const { totals, kept } = recordValue(metadata.savageAttacker);
  if (!Array.isArray(totals) || totals.length !== 2 || !totals.every(Number.isSafeInteger) ||
      (kept !== 0 && kept !== 1) || totals[kept] !== Math.max(...totals)) return;
  return totals[0] + " or " + totals[1] + " · kept " + totals[kept];
}

/** Consume only the seat's projection of the action. Never derive a hidden
 * creature's AC, Constitution, HP or defense from a roll. */
export function weaponStrikeReceipt(value: unknown) {
  const resolution = recordValue(value);
  const metadata = recordValue(recordValue(resolution.action).metadata);
  if (metadata.strike !== true) return;
  const outcome = actionPreviewContinuationMetadata(value).criticalOutcomes[0];
  if (!outcome || outcome.outcome === "unresolved") return;
  const result = outcome.outcome === "miss" ? "Miss" : outcome.finalCritical ? "Critical hit" :
    outcome.criticalNegated ? "Hit · critical negated" : "Hit";
  const effects = Array.isArray(resolution.effects) ? resolution.effects.map(recordValue) : [];
  const damage = effects.find((effect) => effect.type === "damage" && effect.targetActorId === outcome.targetActorId);
  const amount = typeof damage?.amount === "number" ? String(damage.amount) +
    (typeof damage.damageType === "string" ? " " + damage.damageType : "") + " damage" : undefined;
  const events = Array.isArray(resolution.auditEvents) ? resolution.auditEvents.map(recordValue) : [];
  const save = events.find((row) => row.code === "strike.concentration" && row.actorId === outcome.targetActorId);
  const concentration = typeof save?.message === "string" ? save.message : undefined;
  const hp = typeof damage?.before === "number" && typeof damage.after === "number" ?
    damage.before + " → " + damage.after + " HP" : undefined;
  return {
    target: typeof damage?.targetActorName === "string" ? damage.targetActorName : undefined,
    outcome: result, amount, hp, concentration, summary: [result, amount, concentration].filter(Boolean).join(" · "),
  };
}
