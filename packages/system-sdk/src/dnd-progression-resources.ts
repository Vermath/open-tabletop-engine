import type { ProgressionResource } from "@open-tabletop/api-contracts";
import { progressionResourceMaximum } from "@open-tabletop/api-contracts/character-progression";
import { dnd5eSrdClassLevel, type Dnd5eSrdClassLevel } from "./dnd-class-levels.js";

// SRD 5.2.1 class tables. The advancement catalog and live pools read the same
// milestones. A class level here never means the sum of all classes.
export const dnd5eSrdLayOnHandsMax = (level: number) => Math.max(1, Math.floor(level)) * 5;
export const dnd5eSrdMonkFocusMax = (level: number) => level >= 2 ? Math.floor(level) : 0;
export const dnd5eSrdSorceryPointsMax = (level: number) => level >= 2 ? Math.floor(level) : 0;
export const dnd5eSrdFavoredEnemyMax = (level: number) => level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 3 : 2;
export const dnd5eSrdWildShapeMax = (level: number) => level >= 17 ? 4 : level >= 6 ? 3 : level >= 2 ? 2 : 0;

function pool(key: string, max = 1, recovery: "short" | "long" = "long", requiresFeature?: string, ability?: string): ProgressionResource {
  return { key, max, recovery, ...(requiresFeature && { requiresFeature }), ...(ability && { ability }) };
}

export function dnd5eSrdClassResourcePlan(className: string, level: number): ProgressionResource[] {
  const pools: ProgressionResource[] = [];
  switch (className) {
    case "Barbarian":
      pools.push(pool("rage", level >= 17 ? 6 : level >= 12 ? 5 : level >= 6 ? 4 : level >= 3 ? 3 : 2, "short"));
      break;
    case "Bard":
      pools.push(pool("bardicInspiration", 3, level >= 5 ? "short" : "long", undefined, "charisma"));
      break;
    case "Cleric":
      if (level >= 2) pools.push(pool("channelDivinity", level >= 18 ? 4 : level >= 6 ? 3 : 2, "short"));
      break;
    case "Druid":
      if (level >= 2) pools.push(pool("wildShape", dnd5eSrdWildShapeMax(level), "short"));
      if (level >= 5) pools.push(pool("wildResurgence"));
      if (level >= 10) pools.push(pool("moonlightStep", 1, "long", "Moonlight Step", "wisdom"));
      break;
    case "Fighter":
      pools.push(pool("secondWind", level >= 10 ? 4 : level >= 4 ? 3 : 2, "short"));
      if (level >= 2) pools.push(pool("actionSurge", level >= 17 ? 2 : 1, "short"));
      break;
    case "Monk":
      if (level >= 2) pools.push(pool("focus", dnd5eSrdMonkFocusMax(level), "short"), pool("uncannyMetabolism"));
      if (level >= 6) pools.push(pool("wholenessOfBody", 1, "long", "Wholeness of Body", "wisdom"));
      break;
    case "Paladin":
      pools.push(pool("layOnHands", dnd5eSrdLayOnHandsMax(level)));
      if (level >= 2) pools.push(pool("paladinsSmite"));
      if (level >= 3) pools.push(pool("channelDivinity", level >= 11 ? 3 : 2, "short"));
      if (level >= 5) pools.push(pool("faithfulSteed"));
      if (level >= 20) pools.push(pool("holyNimbus", 1, "long", "Holy Nimbus"));
      break;
    case "Ranger":
      pools.push(pool("favoredEnemy", dnd5eSrdFavoredEnemyMax(level)));
      break;
    case "Sorcerer":
      pools.push(pool("innateSorcery", 2));
      if (level >= 2) pools.push(pool("sorceryPoints", dnd5eSrdSorceryPointsMax(level)));
      if (level >= 5) pools.push(pool("sorcerousRestoration"));
      if (level >= 14) pools.push(pool("dragonWings", 1, "long", "Dragon Wings"));
      if (level >= 18) pools.push(pool("dragonCompanion", 1, "long", "Dragon Companion"));
      break;
    case "Warlock":
      if (level >= 2) pools.push(pool("magicalCunning"));
      if (level >= 6) pools.push(pool("fiendLuck", 1, "long", "Dark One's Own Luck", "charisma"));
      if (level >= 14) pools.push(pool("hurlThroughHell", 1, "long", "Hurl Through Hell"));
      break;
    case "Wizard":
      pools.push(pool("arcaneRecovery"));
      if (level >= 14) pools.push(pool("overchannel", 1, "long", "Overchannel"));
      break;
  }
  return pools;
}

/** Keep the historical channelDivinity key for single-class users. Each
 * class's Channel Divinity has its own uses, recovery and action options. */
export function paladinChannelKey(data: Record<string, unknown>) {
  return dnd5eSrdClassLevel({ data }, "Cleric") >= 2 && dnd5eSrdClassLevel({ data }, "Paladin") >= 3
    ? "paladinChannelDivinity" : "channelDivinity";
}

export function defaultDnd5eSrdClassResources(className: string, level = 1, data: Record<string, unknown> = {}) {
  const pools: Record<string, { current: number; max: number; recovery: "short" | "long" }> = {};
  const attributes = typeof data.attributes === "object" && data.attributes ? data.attributes as Record<string, unknown> : {};
  for (const resource of dnd5eSrdClassResourcePlan(className, level)) {
    if (resource.requiresFeature && !(Array.isArray(data.features) && data.features.includes(resource.requiresFeature))) continue;
    const max = progressionResourceMaximum(resource, attributes);
    const key = resource.key === "channelDivinity" && className === "Paladin" ? paladinChannelKey(data) : resource.key;
    pools[key] = { current: max, max, recovery: resource.recovery };
  }
  return pools;
}

/** Keep earlier uses on the class that earned them. A pre-split character
 * with both features keeps the old pool until the next rest and gains no
 * unrecorded uses from a recalculation. */
export function channelUsesByClass(
  stored: Record<string, unknown>,
  previousClasses?: Dnd5eSrdClassLevel[]
): Record<string, unknown> {
  if (!stored.channelDivinity || stored.paladinChannelDivinity) return stored;
  const previous = { data: { classes: previousClasses } };
  if (previousClasses && dnd5eSrdClassLevel(previous, "Cleric") < 2) {
    const { channelDivinity, ...other } = stored;
    return { ...other, paladinChannelDivinity: channelDivinity };
  }
  if (previousClasses && dnd5eSrdClassLevel(previous, "Paladin") < 3) return stored;
  return { ...stored, paladinChannelDivinity: { current: 0 } };
}
