import type { DndWeaponTargetingInput } from "@open-tabletop/api-contracts";
import type { Actor, Item } from "@open-tabletop/core";
import type { ActionPreviewContinuationTicket } from "./action-preview-state.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { dnd5eSrdActorClassLevels } from "./dnd-class-levels.js";
import { numericValue, recordValue, stringValue } from "./sheet-format.js";
import { eligibleRitual, spellActionVariants } from "./spellbook/spells.js";

/** Inputs accepted by the system roll endpoint. Permission, availability, costs
 * and the final roll are always checked by the server. */
export interface ActorActionResourceInput {
  spellSlotLevel?: number;
  useFreeResource?: boolean;
  resourceAmount?: number;
  ritualCast?: boolean;
  usePactSlot?: boolean;
  sneakAttackEligible?: boolean;
  lightExtraAttack?: boolean;
  savageAttacker?: boolean;
  rechargeCheck?: number;
  weaponTargeting?: DndWeaponTargetingInput;
  strike?: boolean;
}

export interface ActorResourceDraft {
  scope: string;
  value: string;
}

interface Pool {
  current: number;
  max: number;
}

interface Cost {
  value: string;
  label: string;
  pool?: Pool;
  input: ActorActionResourceInput;
}

type Control =
  | { kind: "fixed"; label: string }
  | { kind: "points"; value: string; pool?: Pool; max: number }
  | { kind: "cast"; choices: Cost[]; selected: Cost };

export interface ActorResourcePlan {
  input: ActorActionResourceInput;
  control?: Control;
  problem?: string;
  concentration?: boolean;
}

const featureCosts = new Map([
  ["feature-divine-smite-damage", { key: "paladinsSmite", label: "Paladin’s Smite" }],
  ["feature-hunters-mark-cast", { key: "favoredEnemy", label: "Favored Enemy" }],
  ["feature-wild-companion", { key: "wildShape", label: "Wild Shape" }]
]);

function pool(value: unknown): Pool | undefined {
  const data = recordValue(value);
  const current = numericValue(data.current, NaN);
  const max = numericValue(data.max, NaN);
  return Number.isSafeInteger(current) && Number.isSafeInteger(max) && current >= 0 && max > 0 && current <= max
    ? { current, max } : undefined;
}

/** Single-class warlocks store their fixed Pact Magic pool in spellSlots.
 * Multiclass sheets keep pactSlots separate from shared spell slots. */
export function actorSpellPools(actor: Actor) {
  const classes = dnd5eSrdActorClassLevels(actor);
  const pactOnly = classes.length === 1 && classes[0]?.className === "Warlock";
  return [actor.data.spellSlots, ...(!pactOnly ? [actor.data.pactSlots] : [])].flatMap((group, index) => {
    const slots = recordValue(group);
    return Object.keys(slots).filter((key) => /^level[1-9]$/.test(key)).sort().flatMap((key) => {
      const available = pool(slots[key]);
      return available ? [{ ...available, level: Number(key.slice(-1)), pact: pactOnly || index === 1 }] : [];
    });
  });
}

/** Only the selected spell's own controls are eligible. Item IDs can contain
 * hyphens and share prefixes with other IDs. Match the entire action suffix. */
function actionSpell(actor: Actor, items: Item[], rollId: string, metadata?: Record<string, unknown>): Item | undefined {
  if (!rollId.startsWith("spell-")) return;
  return items.find((item) => item.type === "spell" && item.systemId === actor.systemId &&
    item.actorId === actor.id && item.campaignId === actor.campaignId && (item.data.prepared !== false || eligibleRitual(actor, item, metadata)) &&
    spellActionVariants.some(([suffix]) => rollId === "spell-" + item.id + "-" + suffix));
}

export function actorActionResourcePlan(
  actor: Actor | undefined, items: Item[], rollId: string | undefined, consume: boolean, value?: string,
  continuation?: ActionPreviewContinuationTicket, quickRoll?: ActorSheetQuickRoll
): ActorResourcePlan {
  const empty = { input: {} };
  if (!actor || actor.systemId !== "dnd-5e-srd" || !rollId) return empty;
  const resources = recordValue(actor.data.resources);
  if (rollId === "feature-lay-on-hands-healing") {
    const points = pool(resources.layOnHands);
    const max = Math.max(1, Math.min(999, (consume ? points?.current : points?.max) ?? 999));
    const raw = value ?? String(Math.max(1, Math.min(5, points?.current ?? 5)));
    const amount = Number(raw);
    const valid = /^\d+$/.test(raw) && Number.isSafeInteger(amount) && amount >= 1 && amount <= max;
    return {
      control: { kind: "points", value: raw, pool: points, max },
      input: valid ? { resourceAmount: amount } : {},
      ...(!valid ? { problem: "Choose a whole number of points from 1 to " + max + "." } : {})
    };
  }
  const metadata = quickRoll?.id === rollId ? quickRoll.metadata : undefined;
  const spell = actionSpell(actor, items, rollId, metadata);
  const ritual = spell && eligibleRitual(actor, spell, metadata);
  const feature = featureCosts.get(rollId);
  if (!spell && !feature) return empty;
  const data = recordValue(spell?.data);
  const base = feature ? 1 : numericValue(data.level, 0);
  if (!Number.isInteger(base) || base < 0 || base > 9) return empty;
  const concentration = rollId === "feature-hunters-mark-cast" || data.concentration === true;
  // Points buy a campaign spell at its own level, so there is no slot to choose.
  if (typeof data.homebrewAbility === "string" || (data.customContentKind === "spell" && data.resourceCost)) {
    const { resource, amount } = recordValue(data.resourceCost);
    const held = typeof resource === "string" ? recordValue(resources[resource]) : {};
    const label = typeof amount === "number" ? "Costs " + amount + " " + (held.label ?? resource) + (typeof held.current === "number" ? " · " + held.current + " left" : "") : "Free to use";
    return { input: {}, concentration, control: { kind: "fixed", label } };
  }
  if (!base) return { input: {}, concentration, control: { kind: "fixed", label: "Cantrip · no slot" } };
  if (spell && continuation?.spellSlotLevel !== undefined) {
    // A guarded on-hit roll must use the level of this exact attack. The
    // resolver consumes the ticket, never another slot for the same damage.
    return {
      input: { spellSlotLevel: continuation.spellSlotLevel }, concentration,
      control: { kind: "fixed", label: "Level " + continuation.spellSlotLevel + " follow-up · no second slot" }
    };
  }
  // A weapon that is already out strikes at the level that called it up.
  const { rollId: held, castLevel } = recordValue(recordValue(actor.data.rulesEngine).concentration);
  if (spell && data.compendiumId === "spiritual-weapon" && typeof castLevel === "number" && String(held).startsWith("spell-" + spell.id + "-")) {
    return { input: { spellSlotLevel: castLevel }, control: { kind: "fixed", label: "Level " + castLevel + " · already out · no slot" } };
  }
  if (data.noSpellSlotRequired === true || data.atWill === true) {
    return { input: {}, concentration, control: { kind: "fixed", label: "Level " + base + " · no slot" } };
  }
  if (spell && ritual && data.prepared === false) return {
    input: { ritualCast: true }, concentration,
    control: { kind: "fixed", label: "Spellbook ritual · no slot" }
  };
  const choices: Cost[] = [];
  const slots = recordValue(actor.data.spellSlots);
  const classes = dnd5eSrdActorClassLevels(actor);
  const warlock = (spell || rollId === "feature-divine-smite-damage") && classes.some((entry) => entry.className === "Warlock");
  const pactOnly = spell && warlock && (classes.length === 1 || Object.keys(slots).length === 0);
  if (pactOnly) {
    // Do not invent a slot-level choice for fixed Pact Magic casting.
    const pactSlots = classes.length === 1 ? slots : recordValue(actor.data.pactSlots);
    const levels = Object.keys(pactSlots).filter((key) => /^level[1-9]$/.test(key) && pool(pactSlots[key]));
    const level = levels.length === 1 ? levels[0] : undefined;
    choices.push({
      value: "pact", label: level ? "Pact Magic · Level " + level.slice(-1) : "Pact Magic",
      pool: level ? pool(pactSlots[level]) : undefined, input: {}
    });
  } else {
    for (let level = base; level <= 9; level++) {
      const available = pool(slots["level" + level]);
      // Preserve base casting if a legacy sheet has no stored slots. Never
      // silently move to a more expensive slot when the base pool runs out.
      if (level !== base && !available) continue;
      choices.push({
        value: String(level), label: "Level " + level + (level === base ? " slot" : " slot · upcast"),
        pool: available, input: { spellSlotLevel: level }
      });
    }
  }
  const pactLevel = metadata?.pactSlotLevel;
  if (warlock && !pactOnly && typeof pactLevel === "number" && Number.isInteger(pactLevel) && pactLevel >= base && pactLevel <= 5) {
    choices.push({
      value: "pact", label: "Pact Magic · Level " + pactLevel,
      pool: pool(recordValue(actor.data.pactSlots)["level" + pactLevel]), input: { usePactSlot: true }
    });
  }
  if (spell && ritual) {
    choices.push({ value: "ritual", label: metadata?.ritualSource === "prepared" ? "Prepared ritual · no slot" : "Spellbook ritual · no slot", input: { ritualCast: true } });
  }
  const free = feature?.key ?? stringValue(data.freeCastResource) ?? stringValue(data.speciesSpellResource);
  if (free) {
    const label = feature?.label ?? stringValue(data.freeCastResourceLabel) ?? stringValue(data.speciesSpellResourceLabel) ?? spell?.name;
    choices.push({
      value: "feature", label: (label ?? "Feature") + " · no slot", pool: pool(resources[free]), input: { useFreeResource: true }
    });
  }
  const selected = value === undefined ? choices[0] : choices.find((choice) => choice.value === value);
  if (!selected) return {
    control: { kind: "cast", choices, selected: { value: "", label: "Choose a resource", input: {} } },
    input: {}, problem: "Your available resources changed. Choose a resource again."
  };
  return { control: { kind: "cast", choices, selected }, input: selected.input, concentration };
}
