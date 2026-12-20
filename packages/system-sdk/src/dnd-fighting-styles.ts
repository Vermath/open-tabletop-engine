import type { Actor, DiceRollTerm, Item } from "@open-tabletop/api-contracts";
import { dnd5eHasFightingStyle } from "@open-tabletop/api-contracts/dnd-gear";

/** The versatile alternate roll explicitly declares two hands. For a standard
 * attack only a Two-Handed melee weapon qualifies. Keep the fair roll intact
 * and add the difference before applying resistance, absorption or saves. */
export function dnd5eGreatWeaponBonus(
  actor: Actor, weapon: Item | undefined, rollId: string, terms: readonly DiceRollTerm[] = []
): number | undefined {
  if (!weapon || weapon.type !== "item" || weapon.actorId !== actor.id || weapon.data.weaponKind !== "melee" ||
      !Array.isArray(weapon.data.properties) || !dnd5eHasFightingStyle(actor.data, "great-weapon-fighting")) return;
  const properties = weapon.data.properties.map((value) => String(value).toLowerCase());
  const primary = rollId === "item-" + weapon.id + "-damage" && properties.includes("two-handed");
  const versatile = rollId === "item-" + weapon.id + "-versatile-damage" && properties.includes("versatile");
  if (!primary && !versatile) return;
  let bonus = 0;
  for (const term of terms) {
    if (term.type !== "die" || term.sign === -1 || term.fate || term.success) continue;
    for (const value of term.kept ?? term.results ?? []) {
      if (value === 1 || value === 2) bonus += 3 - value;
    }
  }
  return bonus;
}
