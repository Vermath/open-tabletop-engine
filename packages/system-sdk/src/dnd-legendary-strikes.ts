import type {
  Actor, DndLegendaryStrike, DndLegendaryStrikeResult, DndLegendaryTarget,
} from "@open-tabletop/api-contracts";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS } from "./dnd-monster-stat-blocks.js";
import { dnd5eSrdCriticalDamageFormula } from "./dnd-rules-completion.js";

const strikeOptions: Record<string, { names: string[]; reminder: string }> = {
  Lash: { names: ["Tentacle"], reminder: "Review the grapple on a hit." },
  Pounce: { names: ["Rend"], reminder: "Move up to half speed before attacking." },
  "Tail Swipe": { names: ["Rend"], reminder: "Make one Rend attack." },
  "Arcane Prowl": { names: ["Claw"], reminder: "You may teleport up to 30 ft to an empty space you can see before attacking." },
  "Deathless Strike": { names: ["Grave Strike"], reminder: "Move up to half speed before attacking." },
  "Necrotic Strike": { names: ["Rotting Fist", "Channel Negative Energy"], reminder: "Choose one attack. Review any curse separately." },
};

// Only these SRD options carry an explicit wait until the monster's next turn.
// Other choices (including Lash and Pounce) may be used again on a later turn.
const onceBetweenTurns = new Set([
  "Banish", "Beguile", "Blinding Gaze", "Chill", "Cloaked Flight", "Cloud of Insects", "Cold Gale",
  "Commanding Presence", "Disrupt Life", "Dread Command", "Fiery Rays", "Freezing Burst", "Frightening Gaze",
  "Frightful Presence", "Giggling Magic", "Glare", "Mind Jolt", "Noxious Miasma", "Scorching Sands", "Sonic Boom",
  "Toxic Ink", "Weight of Years",
]);

const fields = (row: unknown): Record<string, unknown> =>
  row && typeof row === "object" && !Array.isArray(row) ? row as Record<string, unknown> : {};

function sourceBlock(actor: Actor) {
  const id = fields(actor.data.monster).threatId;
  return typeof id === "string" && Object.hasOwn(DND_5E_SRD_MONSTER_STAT_BLOCKS, id)
    ? DND_5E_SRD_MONSTER_STAT_BLOCKS[id] : undefined;
}

export function limitedLegendaryOption(actor: Actor, name: string): boolean {
  return onceBetweenTurns.has(name) && !!sourceBlock(actor)?.legendaryActions?.options.includes(name);
}

/** Only canonical SRD attack pairs qualify. Modified attacks, prose and other
 * options stay manual. Never guess a damage split from a free-form formula. */
export function dndLegendaryStrikes(actor: Actor, options: string[]): DndLegendaryStrike[] {
  const source = sourceBlock(actor);
  const actions = fields(fields(actor.data.monster).statBlock).actions;
  if (!source?.legendaryActions || !Array.isArray(actions)) return [];
  const actual = actions.map(fields);
  const strikes: DndLegendaryStrike[] = [];
  for (const optionName of source.legendaryActions.options) {
    if (!options.includes(optionName) || !Object.hasOwn(strikeOptions, optionName)) continue;
    const { names, reminder } = strikeOptions[optionName]!;
    for (const name of names) {
      const action = source.actions.find((row) => row.name === name);
      const owned = actual.find((row) => row.name === name);
      if (!action?.damageFormula || !action.damageType || action.attackBonus === undefined || !owned ||
          owned.attackBonus !== action.attackBonus || owned.damageFormula !== action.damageFormula ||
          owned.damageType !== action.damageType || owned.range !== action.range) continue;
      const [type, rider] = action.damageType.split("/");
      const parts = /^(\d+d\d+\+\d+)(?:\+(\d+d\d+))?$/.exec(action.damageFormula);
      if (!type || !parts?.[1] || Boolean(rider) !== Boolean(parts[2])) continue;
      const components = [{ damageType: type, formula: parts[1] }];
      if (rider && parts[2]) components.push({ damageType: rider, formula: parts[2] });
      strikes.push({ optionName, name, attackBonus: action.attackBonus, range: action.range ?? "", reminder, components });
    }
  }
  return strikes;
}

/** Roll at the same time as the use is spent. Defenses and any HP changes
 * belong to the subsequent reviewed typed-damage command. */
export function resolveDndLegendaryStrike(
  strike: DndLegendaryStrike, target: DndLegendaryTarget, armorClass: number,
  criticalHitsBecomeNormal: boolean, roll: (formula: string) => number,
): DndLegendaryStrikeResult {
  const dice = [roll("1d20")];
  if (target.mode !== "normal") dice.push(roll("1d20"));
  const kept = target.mode === "disadvantage" ? Math.min(...dice) : Math.max(...dice);
  const total = kept + strike.attackBonus;
  const hit = kept === 20 || (kept !== 1 && total >= armorClass);
  const criticalHit = kept === 20 && !criticalHitsBecomeNormal;
  const components = hit ? strike.components.map((part) => {
    const formula = criticalHit ? dnd5eSrdCriticalDamageFormula(part.formula) : part.formula;
    return { damageType: part.damageType, formula, amount: roll(formula) };
  }) : [];
  return { ...target, dice, attackBonus: strike.attackBonus, total, armorClass, hit, criticalHit, components };
}
