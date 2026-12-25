/** On Gentle and Fair, a lucky critical hit from a creature the AI plays never ends somebody's fight. When it could, it
 * counts as a normal hit, by the same rule as Adamantine Armor. That is settled from hit points and the damage formula
 * before any damage is rolled, and the result says so. No die is changed. */
import type { Actor, Combat } from "@open-tabletop/core";
import { dnd5eSrdCriticalDamageFormula, dnd5eSrdTemporaryHitPoints } from "@open-tabletop/system-sdk";
import { pilotPlays } from "./monster-pilot.js";
import { highestRoll, hitPointsOf } from "./monster-tactics.js";
import type { StateStore } from "./store.js";

export function softensCritical(store: StateStore, combat: Combat | undefined, attacker: Actor, target: Actor, damageFormulas: readonly string[]): boolean {
  if (!combat?.active || !combat.monsterPilot || combat.monsterPilot.style === "tough" || target.type !== "character") return false;
  if (!combat.combatants.some((row) => row.actorId === attacker.id && pilotPlays(store, combat, row))) return false;
  const left = hitPointsOf(target).hp + dnd5eSrdTemporaryHitPoints(target.data).current;
  return damageFormulas.some((formula) => /d\d/i.test(formula) && highestRoll(dnd5eSrdCriticalDamageFormula(formula)) >= left);
}

/** Every damage row that belongs to an attack: "monster-claw-attack" goes with "monster-claw-damage". */
export function damageFormulasFor(attackRollId: string, rolls: readonly { id: string; formula: string }[]): string[] {
  if (!attackRollId.endsWith("-attack")) return [];
  const stem = attackRollId.slice(0, -"attack".length);
  return rolls.filter((row) => row.id === stem + "damage" || row.id === stem + "versatile-damage").map((row) => row.formula);
}
