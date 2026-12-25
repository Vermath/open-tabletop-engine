import { readDndMechanics } from "@open-tabletop/api-contracts/dnd-mechanics";
import type { AreaSpellImpact, AreaSpellSlot } from "@open-tabletop/api-contracts";
import type { Actor, AreaSpellProfile, Combat, Item } from "@open-tabletop/core";
import {
  applyDnd5eSrdCalculationOverridesToRolls, combineDnd5eSrdD20RollMode, dnd5eSrdActorClassLevels, dnd5eSrdActorConditions,
  dnd5eSrdClassLevel, dnd5eSrdPactLevel, dnd5eSrdShieldSpell, dnd5eSrdWithShield, dnd5eSrdSavingThrow, parseDnd5eSrdActorManagedData,
  parseDnd5eSrdItemManagedData, resolveDnd5eSrdAction, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { spellCompendiumId } from "./actor-spells.js";
import { isRecord } from "./route-input.js";
import type { DamageBatchOutcome } from "./dnd-damage-batch.js";
import type { StateStore } from "./store.js";
import { systemActionFormula, systemQuickRolls } from "./system-catalog.js";

export class AreaSpellError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 409 = 400) { super(message); }
}

export function validateSpellSheet(actor: Actor, items: Item[]) {
  if (!parseDnd5eSrdActorManagedData(actor).ok || items.some(item =>
    item.systemId === actor.systemId && !parseDnd5eSrdItemManagedData(item).ok)) {
    throw new AreaSpellError("Review the D&D validation issues on this sheet before resolving a spell.");
  }
}

export function fallen(actor: Actor) {
  return actor.data.lifeState === "dead" || actor.data.lifeState === "defeated" ||
    dnd5eSrdActorConditions(actor).some(row => row.id === "dead");
}

export function spellResourceOptions(slot: AreaSpellSlot) {
  if (slot === "feature") return { useFreeResource: true };
  return slot === "pact" ? { usePactSlot: true } : slot ? { spellSlotLevel: slot } : {};
}

/** The standard quick roll supplies the actual DC, class ability, upcasting,
 * preparation checks, slot pool, turn ledger and reaction availability. */
export function spellAction(
  store: StateStore, actor: Actor, items: Item[], item: Item, combat?: Combat, mode: "save" | "attack" | "darts" | "shield" | "effect" | "weapon" | "automatic" = "save",
) {
  const reaction = item.data.action === "reaction";
  const bonus = item.data.action === "bonus";
  const rollId = "spell-" + item.id + (reaction || mode === "effect" ? "-effect" : mode === "attack" || mode === "weapon" ? "-attack" : "-damage");
  const context = calculationOverrideContextForActor(store, actor, items);
  const rolls = systemQuickRolls(actor, items, context);
  const roll = rolls.find(entry => entry.id === rollId);
  const save = roll?.metadata?.save;
  const dc = isRecord(save) && typeof save.dc === "number" && Number.isSafeInteger(save.dc) ? save.dc : undefined;
  if (!roll || (mode === "save" && dc === undefined) || (mode === "effect" && !!item.data.save && dc === undefined) || (mode === "attack" && roll.metadata?.attackType !== "spell") ||
      typeof item.data.level !== "number" || item.data.level < 0 || item.data.level > 9 || fallen(actor)) {
    throw new AreaSpellError("Choose an available spell on a living caster's sheet.");
  }
  const level = item.data.level;
  // Holy Power, Focus and the like stand in for the slot.
  const { resourceCost, resourceGain } = item.data.customContentKind === "spell" ? readDndMechanics(item.data, "data", () => {}) : {};
  const pays = !!resourceCost || (!level && !!resourceGain);
  const grant = roll.metadata?.freeCastResource;
  const pact = dnd5eSrdPactLevel(actor);
  const purePact = pact && (dnd5eSrdActorClassLevels(actor).length === 1 ||
    !isRecord(actor.data.spellSlots) || !Object.keys(actor.data.spellSlots).length);
  const slots: AreaSpellSlot[] = [];
  if (!level || resourceCost) slots.push(0);
  else {
    if (!purePact) for (let i = level; i <= 9; i++) slots.push(i);
    if (pact && pact >= level) slots.push("pact");
    if (typeof grant === "string" && grant) slots.push("feature");
  }
  function use(slot: AreaSpellSlot, now: string, completed = true) {
    if (!slots.includes(slot)) throw new AreaSpellError("Choose an eligible slot or spell feature.");
    const options = spellResourceOptions(slot);
    const formula = systemActionFormula(actor, items, rollId, options, context) ?? roll!.formula;
    // Counterspell preserves the slot, not a separate feature use. An
    // interrupted spell spends its Action without starting concentration.
    const consumeResources = pays ? completed : level > 0 && (completed || slot === "feature");
    // Calling the weapon up spends the slot. The attack that goes with it takes
    // the Bonus Action, like every later one. So the Bonus Action must still be
    // there, and an interrupted casting takes it because no attack will.
    const summons = mode === "weapon" && completed;
    const spent = slot === "pact" ? pact! : slot === "feature" || resourceCost ? level : slot;
    if (summons) use(slot, now, false);
    const metadata = { ...roll!.metadata, ...(mode === "weapon" && { effectKind: undefined }), ...(summons && { concentration: true, duration: item.data.duration, castLevel: spent, activation: "free" }),
      ...(!completed && { concentration: false }) };
    const action = resolveDnd5eSrdAction({ actor, items, roll: { ...roll!, formula, metadata }, combat, now,
      options: { ...options, commit: true, applyEffect: false, consumeResources } });
    if (action.blocked) throw new AreaSpellError(action.blocked.reason);
    if (action.action.kind !== (reaction ? "reaction" : summons ? "free" : bonus ? "bonusAction" : "action") || action.itemUpdates.length ||
        action.actorUpdates.some(row => row.actorId !== actor.id) || action.concentrationCleanups?.length) {
      throw new AreaSpellError("Resolve this spell with the sheet's standard action instead.");
    }
    const cost = action.resourceConsumption[0];
    const expected = slot === "feature" ? "resource" : slot === "pact" ? "pactSlot" : "spellSlot";
    if (pays) {
      if (action.resourceConsumption.length !== (consumeResources && resourceCost ? 1 : 0) ||
          (cost && (cost.type !== "resource" || cost.key !== resourceCost?.resource || cost.amount !== resourceCost.amount))) {
        throw new AreaSpellError("Check the ability's cost and available resources on this sheet.");
      }
    } else if (consumeResources && (action.resourceConsumption.length !== 1 || cost?.type !== expected ||
        cost.amount !== 1 || (slot === "feature" && cost.key !== grant))) {
      throw new AreaSpellError("Check the spell cost and available resources on this sheet.");
    }
    const update = action.actorUpdates[0];
    const second = rolls.find(entry => entry.id === "spell-" + item.id + "-secondary-damage");
    const secondary = second && (systemActionFormula(actor, items, second.id, options, context) ?? second.formula);
    return { formula, secondary, level: spent, cost, actor: update ? { ...actor, data: update.after } : undefined };
  }
  function availableSlots(now: string) {
    return slots.filter(slot => {
      try { use(slot, now); return true; }
      catch (error) { if (error instanceof AreaSpellError) return false; throw error; }
    });
  }
  return { rollId, roll, slots, availableSlots, use, dc: dc ?? 0, features: new Set(rolls.map(row => row.id)) };
}

/** Shared Shield debit. The caller checks ownership, approval and an actual
 * hit or dart allocation. A preview never mutates the supplied actor. */
export function resolveShieldSpell(store: StateStore, actor: Actor, items: Item[], item: Item, combat?: Combat) {
  if (item.actorId !== actor.id || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId ||
      !dnd5eSrdShieldSpell(item) || item.data.prepared === false || item.data.concentration ||
      spellCompendiumId(item) !== "shield" || !items.includes(item) ||
      (combat && (combat.campaignId !== actor.campaignId || !combat.active ||
        !combat.combatants.some(row => row.actorId === actor.id && !row.defeated)))) {
    throw new AreaSpellError("Choose a prepared Shield spell on a character in this combat.");
  }
  validateSpellSheet(actor, items);
  const action = spellAction(store, actor, items, item, combat, "shield");
  const slots = action.availableSlots(new Date().toISOString());
  const use = (slot: AreaSpellSlot, now: string) => {
    if (!slots.includes(slot)) throw new AreaSpellError("Choose an available slot or feature for Shield.");
    const result = action.use(slot, now);
    if (!result.actor || !result.cost) throw new AreaSpellError("Shield needs one spell slot or feature use.");
    return { actor: dnd5eSrdWithShield(result.actor, item, combat), cost: result.cost };
  };
  return { slots, use, rollId: action.rollId };
}

/** A separate class copy must not hide a feat's eligible Shield. All
 * copies give +5 AC, and the defender still chooses the payment. */
export function shieldFor(store: StateStore, target: Actor, items: Item[], combat?: Combat) {
  let standard: ReturnType<typeof resolveShieldSpell> | undefined;
  for (const item of items) {
    if (!dnd5eSrdShieldSpell(item) || (standard && !item.data.freeCastResource && !item.data.speciesSpellResource)) continue;
    try {
      const spell = resolveShieldSpell(store, target, items, item, combat);
      if (spell.slots.includes("feature")) return spell;
      if (spell.slots.length) standard ??= spell;
    } catch (error) {
      if (!(error instanceof AreaSpellError)) throw error;
    }
  }
  return standard;
}

function condition(actor: Actor, ...ids: string[]) {
  return dnd5eSrdActorConditions(actor).some(row => ids.includes(row.id));
}

export function hasEvasion(actor: Actor, profile: Pick<AreaSpellProfile, "ability" | "half">) {
  return profile.ability === "dexterity" && profile.half &&
    (dnd5eSrdClassLevel(actor, "Rogue") >= 7 || dnd5eSrdClassLevel(actor, "Monk") >= 7) &&
    !condition(actor, "incapacitated", "paralyzed", "petrified", "stunned", "unconscious");
}

function sources(value: unknown) {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string") : [];
}

export function spellSave(store: StateStore, actor: Actor, items: Item[], ability: string, spellId?: string): QuickRoll {
  const base = dnd5eSrdSavingThrow(actor, ability, items);
  if (base.metadata?.automaticFailure) return base;
  const monster = isRecord(actor.data.monster) ? actor.data.monster : {};
  const stats = isRecord(monster.statBlock) ? monster.statBlock : {};
  const creatureType = String(stats.creatureType ?? actor.data.creatureType);
  if (spellId === "blight" && /^plant\b/i.test(creatureType)) {
    return { ...base, metadata: { ...base.metadata, automaticFailure: true } };
  }
  const context = calculationOverrideContextForActor(store, actor, items);
  if (context?.effective.length) {
    const [override] = applyDnd5eSrdCalculationOverridesToRolls([base], context);
    if (override?.metadata?.calculationOverride) return override;
  }
  const advantage = sources(base.metadata?.advantageSources);
  const disadvantage = sources(base.metadata?.disadvantageSources);
  if (spellId && Array.isArray(stats.traits) && stats.traits.some(entry => isRecord(entry) && entry.name === "Magic Resistance")) {
    advantage.push("Magic Resistance");
  }
  if (spellId === "shatter" && /^construct\b/i.test(creatureType)) {
    disadvantage.push("Construct");
  }
  const mode = combineDnd5eSrdD20RollMode(advantage, disadvantage);
  return { ...base, formula: base.formula.replace(/^(1d20|2d20k[hl]1)/, mode.d20) };
}

export function spellImpact(hit: DamageBatchOutcome, detail: Pick<AreaSpellImpact, "save" | "cover" | "incoming" | "strikeIndex">): AreaSpellImpact {
  return {
    actorId: hit.actorId, ...detail, damage: hit.totalDamage,
    ...(hit.components.length > 1 ? { defense: "by type", components: hit.components } : { defense: hit.components[0]!.defense }),
    hpBefore: hit.hitPointsBefore, hpAfter: hit.hitPointsAfter, absorbed: hit.absorbedByTemporaryHitPoints,
    ...(hit.lifecycle && { lifeState: hit.lifecycle.state, deathSaveFailures: hit.lifecycle.deathSaveFailures, massiveDamage: hit.lifecycle.massiveDamage }),
    ...(hit.concentration && { concentration: hit.concentration }),
    ...(hit.linkedActorIds && { linkedActorIds: hit.linkedActorIds }),
  };
}
