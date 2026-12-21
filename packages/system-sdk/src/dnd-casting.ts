import type { Actor, Item } from "@open-tabletop/api-contracts";
import { DND_5E_SRD_DIVINE_SMITE_ROLL_ID } from "./dnd-roll-identifiers.js";
import { dnd5eSrdActorClassLevels, dnd5eSrdCharacterLevel } from "./dnd-class-levels.js";
import { dnd5eSrdCurrentSpellGrant, dnd5eSrdRitualSource } from "./dnd-spell-preparation.js";
import type { QuickRoll, SystemActionUseOptions } from "./index.js";

export function dnd5eSrdWarlockPactMagicSlotLevel(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 9) return 5;
  if (normalized >= 7) return 4;
  if (normalized >= 5) return 3;
  if (normalized >= 3) return 2;
  return 1;
}

export function dnd5eSrdPactLevel(actor: Actor): number | undefined {
  const warlock = dnd5eSrdActorClassLevels(actor).find((entry) => entry.className === "Warlock");
  return warlock ? dnd5eSrdWarlockPactMagicSlotLevel(warlock.level) : undefined;
}

function validSpell(actor: Actor, item?: Item): item is Item {
  return actor.systemId === "dnd-5e-srd" && item?.type === "spell" && item.systemId === actor.systemId &&
    item.actorId === actor.id && item.campaignId === actor.campaignId &&
    typeof item.data.level === "number" && Number.isInteger(item.data.level) && item.data.level >= 1 && item.data.level <= 9 &&
    !(typeof item.data.minimumCharacterLevel === "number" && item.data.minimumCharacterLevel > dnd5eSrdCharacterLevel(actor));
}

function canSpendPact(item: Item, level: number): boolean {
  return item.data.prepared !== false && item.data.atWill !== true && item.data.noSpellSlotRequired !== true &&
    typeof item.data.level === "number" && item.data.level <= level;
}

/** Add eligibility to private sheet rolls, never to the persisted spell or a public roll. */
export function dnd5eSrdCastingRolls(actor: Actor, items: Item[], rolls: QuickRoll[]): QuickRoll[] {
  const pact = dnd5eSrdPactLevel(actor);
  const spells = new Map(items.filter((item) => validSpell(actor, item)).map((item) => [item.id, item]));
  if (!spells.size && !pact) return rolls;
  return rolls.map((roll) => {
    if (pact && roll.id === DND_5E_SRD_DIVINE_SMITE_ROLL_ID) {
      return { ...roll, metadata: { ...roll.metadata, pactSlotLevel: pact } };
    }
    if (!roll.id.startsWith("spell-")) return roll;
    const source = roll.id.endsWith("-attack")
      ? roll.id.slice("spell-".length, -"-attack".length) : roll.metadata?.sourceItemId;
    if (typeof source !== "string") return roll;
    const item = spells.get(source);
    if (!item) return roll;
    const ritual = dnd5eSrdRitualSource(actor, item);
    const slot = pact && canSpendPact(item, pact) ? pact : undefined;
    if (!ritual && !slot) return roll;
    return { ...roll, metadata: {
      ...roll.metadata, ...(ritual ? { ritualCastable: true, ritualSource: ritual } : {}), ...(slot ? { pactSlotLevel: slot } : {})
    } };
  });
}

/** Check raw request values before numeric normalization and before resolving a stored action. */
export function dnd5eSrdCastingRequestError(options: Partial<Record<keyof SystemActionUseOptions, unknown>>): string | undefined {
  if ([options.ritualCast, options.usePactSlot].some((option) => option !== undefined && typeof option !== "boolean")) {
    return "ritualCast and usePactSlot must be booleans.";
  }
  if (!options.ritualCast && !options.usePactSlot) return;
  if ((options.ritualCast && options.usePactSlot) || (options.useFreeResource !== false && options.useFreeResource !== undefined) ||
      options.resourceAmount !== undefined || options.spellSlotLevel !== undefined) {
    return "Choose exactly one casting option. Rituals and Pact Magic set their own spell level.";
  }
}

/** Shared preflight for resolution (even a roll without spending) and resource use.
 * Never authorize a spell from metadata supplied with a roll. */
export function dnd5eSrdCastingProblem(actor: Actor, item: Item | undefined, rollId: string, options: SystemActionUseOptions) {
  const invalid = (reason: string) => ({ code: "casting_choice_invalid", reason });
  const error = dnd5eSrdCastingRequestError(options);
  if (error) return invalid(error);
  if (rollId === DND_5E_SRD_DIVINE_SMITE_ROLL_ID) {
    if (options.usePactSlot && !dnd5eSrdPactLevel(actor)) return invalid(actor.name + " has no Pact Magic slots.");
    if (options.ritualCast || options.resourceAmount !== undefined ||
        (options.spellSlotLevel !== undefined && (options.useFreeResource || !Number.isInteger(options.spellSlotLevel) ||
          options.spellSlotLevel < 1 || options.spellSlotLevel > 9))) {
      return invalid("Choose one spell slot or the free base-level Divine Smite cast.");
    }
    return;
  }
  if (item?.type === "spell") {
    const current = dnd5eSrdCurrentSpellGrant(actor, item);
    if (typeof current.data.minimumCharacterLevel === "number" && current.data.minimumCharacterLevel > dnd5eSrdCharacterLevel(actor)) {
      return invalid(item.name + " is not available at this character level.");
    }
    if (options.useFreeResource && item.data.speciesSpellResource && !current.data.speciesSpellResource && !current.data.freeCastResource) {
      return invalid(item.name + " has no automatic lineage cast at this level and ability. Check the spellbook with your GM.");
    }
    if (options.resourceAmount !== undefined) return invalid("Choose a single casting resource.");
    const base = current.data.level;
    if (options.useFreeResource && (!current.data.freeCastResource && !current.data.speciesSpellResource ||
        options.spellSlotLevel !== undefined || base === 0)) {
      return invalid("Choose a free cast offered for this spell at its base level, without a slot.");
    }
    if (options.spellSlotLevel !== undefined && (!Number.isInteger(options.spellSlotLevel) ||
        options.spellSlotLevel < 1 || options.spellSlotLevel > 9 || typeof base !== "number" || base <= 0 ||
        options.spellSlotLevel < base || ((current.data.atWill === true || current.data.noSpellSlotRequired === true) &&
          options.spellSlotLevel > base))) {
      return invalid("Choose an available slot at or above the spell’s level. Cantrips and at-will spells cannot be upcast.");
    }
    if (current.data.prepared === false && !options.ritualCast) {
      return { code: "spell_not_prepared", reason: item.name + " must be prepared or explicitly cast as an eligible Wizard ritual before its actions can be used." };
    }
    item = current;
  }
  if (!options.ritualCast && !options.usePactSlot) return;
  if (!validSpell(actor, item) || !["attack", "damage", "secondary-damage", "effect", "healing"].some((suffix) => rollId === "spell-" + item.id + "-" + suffix)) {
    return invalid("Choose a leveled spell available to this character.");
  }
  if (options.ritualCast) {
    if (!dnd5eSrdRitualSource(actor, item)) {
      return { code: "ritual_cast_unavailable", reason: item.name + " must be a prepared ritual or a ritual in this Wizard’s spellbook." };
    }
    return;
  }
  const level = dnd5eSrdPactLevel(actor);
  if (!level) return invalid(actor.name + " has no Pact Magic slots.");
  if (!canSpendPact(item, level)) return invalid("Choose a prepared spell that can use a level " + level + " Pact Magic slot.");
}
