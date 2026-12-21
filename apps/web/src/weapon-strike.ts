import type { Actor, Combat, Item } from "@open-tabletop/core";
import { dndRuleDamageTypes } from "@open-tabletop/api-contracts/table-rules";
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
      attack?.metadata?.attackType !== "weapon" || !combat?.active ||
      ![actor, target].every((row) => combat.combatants.some((turn) => turn.actorId === row.id))) return;
  const weapon = items.find((row) => row.actorId === actor.id && row.type === "item" && attack.id === "item-" + row.id + "-attack");
  if (!weapon || weapon.data.equipped !== true || !dndRuleDamageTypes.some((type) => type === weapon.data.damageType)) return;
  const damage = actions?.find((roll) => roll.id === "item-" + weapon.id + "-damage");
  if (!damage || damage.metadata?.damageTypeOptions || damage.metadata?.damageBreakdown || damage.metadata?.damageTypes) return;
  return {
    scope: JSON.stringify([combat.id, combat.round, combat.turnIndex, actor.id, target.id, weapon.id]),
    label: damage.formula + " " + weapon.data.damageType,
  };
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
