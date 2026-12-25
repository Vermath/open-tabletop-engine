import type {
  AreaSpellCheck, AreaSpellImpact, AreaSpellReview, AreaSpellResult, AreaSpellRulings, AreaSpellSave, AreaSpellTarget,
} from "@open-tabletop/api-contracts";
import { createTimestamped, tokenCenter, type Actor, type Combat, type DiceRoll, type StoredAreaSpell } from "@open-tabletop/core";
import { dnd5eSrdCoverBonus, dnd5eSrdSunburstBlindness, type SystemActionConsumption } from "@open-tabletop/system-sdk";
import { AreaSpellError, fallen, spellImpact, spellSave, validateSpellSheet } from "./area-spell-actions.js";
import { changedSpell, type AreaSpellContext } from "./area-spell-context.js";
import { resolveSpellStrikes, validateStrikeRulings } from "./area-spell-strikes.js";
import { applyHomebrewAftermath, applySpellCondition, pushSpellTargets } from "./spell-aftermath.js";
import { concentrationOn } from "./combat-zone-state.js";
import { syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import { resolveDamageBatch, type DamageBatchHit } from "./dnd-damage-batch.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { heldDice } from "./held-dice.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export interface AreaResolution {
  actors: Actor[];
  combat?: Combat;
  result: AreaSpellResult;
  costs: Array<{ actorId: string; cost: SystemActionConsumption }>;
  dice: StoredAreaSpell["dice"];
  used: DiceRoll[];
}

/** Cache each actual die by its job in this cast. Changing a cover ruling or
 * checking the result after a restart must not generate a different save. */
export function castDice(entry: Pick<StoredAreaSpell, "campaignId" | "dice">, userId: string, applyingReview: boolean, refreshChanged = false, rollFair = rollFormulaWithFairness as (formula: string) => ReturnType<typeof rollFormulaWithFairness>) {
  const dice = [...entry.dice];
  const used: DiceRoll[] = [];
  function recordRoll(key: string, actor: Actor | undefined, formula: string, label: string) {
    let record = dice.find(row => row.key === key);
    if (record && record.roll.formula !== formula) {
      if (applyingReview || !refreshChanged) throw changedSpell();
      // An explicit new review of a stale hazard uses the current bonuses.
      dice.splice(dice.indexOf(record), 1);
      record = undefined;
    }
    if (!record) {
      if (applyingReview) throw changedSpell();
      const { rolled, fairness } = rollFair(formula);
      const value: DiceRoll = createTimestamped("roll", {
        campaignId: entry.campaignId, actorId: actor?.id, userId, formula, label: label.slice(0, 160),
        terms: rolled.terms, total: rolled.total, fairness, visibility: "whisper" as const,
      });
      record = { key, roll: value };
      dice.push(record);
    }
    used.push(record.roll);
    return record.roll;
  }
  const roll = (...args: Parameters<typeof recordRoll>) => recordRoll(...args).total;
  return { dice, used, roll, recordRoll };
}

function check(dc: number, manual: AreaSpellSave | "sculpt" | undefined, automaticFailure: boolean, roll: () => number): AreaSpellCheck {
  if (manual) return { passed: manual !== "failure", dc, ...(manual === "sculpt" && { automatic: true }) };
  if (automaticFailure) return { passed: false, dc, automatic: true };
  const total = roll();
  return { passed: total >= dc, dc, total };
}

type DamageReview = Pick<AreaSpellReview, "damageType" | "formula" | "components" | "dc" | "ability" | "targets">;

export function validateRulings(review: DamageReview & Partial<AreaSpellReview>, rulings: AreaSpellRulings) {
  const targets = rulings.targets ?? [];
  const counters = rulings.counters ?? [];
  const offers = review.counters ?? [];
  if (!review.aim && (counters.length || rulings.allowPosition)) throw new AreaSpellError("Only saves and damage can change on a triggered area.");
  validateStrikeRulings(review.directed, review.result, rulings, review.targets);
  for (const field of [rulings, ...targets]) {
    if (review.components && field.damage !== undefined) throw new AreaSpellError("Enter split damage by type.");
    if (field.components && (new Set(field.components.map(row => row.damageType)).size !== field.components.length ||
        field.components.some(row => !review.components?.some(part => part.damageType === row.damageType)))) {
      throw new AreaSpellError("Enter one value for each listed damage type.");
    }
  }
  if (review.manualReason) throw new AreaSpellError(review.manualReason);
  if ((review.blocked || (review.distance ?? 0) > (review.range ?? 0) + 1e-7) && !rulings.allowPosition) {
    throw new AreaSpellError("The chosen point is blocked or out of range. Move it or record a GM ruling.");
  }
  if (new Set(targets.map(row => row.actorId)).size !== targets.length ||
      targets.some(row => !review.targets.some(target => target.actorId === row.actorId))) {
    throw new AreaSpellError("Make one ruling per affected character.");
  }
  if (new Set(counters.map(row => row.actorId)).size !== counters.length) {
    throw new AreaSpellError("A creature can only attempt one reaction.");
  }
  for (const field of counters) {
    const option = offers.find(row => row.actorId === field.actorId);
    if (!option?.slots.includes(field.slot) || (option.player && option.choice !== field.slot)) {
      throw new AreaSpellError("Choose a ready reaction using the exact option offered by that player.");
    }
  }
  if (targets.filter(row => row.save === "sculpt").length > (review.level ?? 0) + 1 ||
      targets.some(row => row.save === "sculpt" && !review.targets.some(target => target.actorId === row.actorId && target.sculpt))) {
    throw new AreaSpellError("Sculpt Spells only protects visible creatures other than the caster, up to 1 + spell level.");
  }
  for (const row of targets) {
    const target = review.targets.find(target => target.actorId === row.actorId)!;
    if ((row.exclude || (row.cover ?? target.cover) === "total") &&
        (row.damage !== undefined || row.components || row.concentration || row.save || row.strikes?.length)) {
      throw new AreaSpellError("Clear saves and damage for spared or fully covered targets.");
    }
  }
  const skipped = offers.some(row => row.player && row.choice !== "pass" &&
    !counters.some(selected => selected.actorId === row.actorId));
  const override = rulings.allowPosition || rulings.damage !== undefined || rulings.components || counters.some(row => row.save) ||
    targets.some(row => row.exclude || row.cover || (row.save && row.save !== "sculpt") || row.damage !== undefined || row.components || row.concentration || row.strikes?.length);
  if (!rulings.note?.trim() && (override || skipped)) {
    throw new AreaSpellError(skipped
      ? "Invite eligible players, wait for their replies, or record why you are skipping reactions."
      : "Write a brief GM note for the manual ruling.");
  }
}

function afterSave(half: boolean, target: AreaSpellTarget, raw: number, saved: boolean) {
  if (target.evasion) return saved ? 0 : Math.floor(raw / 2);
  if (saved) return half ? Math.floor(raw / 2) : 0;
  return raw;
}

/** No state, rolls or resources are published until the complete plan is valid.
 * A review is replayed on commit, against the exact input and original dice. */
export function resolveAreaSpell(
  store: StateStore, userId: string, entry: StoredAreaSpell, context: AreaSpellContext,
  rulings: AreaSpellRulings, now: string, applyingReview = false,
): AreaResolution {
  validateRulings(entry.review, rulings);
  const { caster, inventory, reactors, review } = context;
  // A withdrawn cast keeps its dice for this caster's next one.
  const held = entry.dice.length ? undefined : heldDice(store, { actor: caster, purpose: "area-spell" });
  const rolls = castDice(entry, userId, applyingReview, false, held?.roll);
  const { roll, used, dice } = rolls;
  const result: AreaSpellResult = { countered: false, attempts: [], impacts: [] };
  const changed = new Map<string, Actor>();
  const costs: AreaResolution["costs"] = [];
  const spend = (actorId: string, use: AreaSpellContext["use"]) => {
    if (use.cost) costs.push({ actorId, cost: use.cost });
    if (use.actor) changed.set(actorId, use.actor);
  };

  for (const choice of rulings.counters ?? []) {
    const { actorId, slot } = choice;
    const reactor = reactors.get(actorId)!;
    spend(actorId, reactor.action.use(slot, now));
    const defense = spellSave(store, caster, inventory.get(caster.id) ?? [], "constitution", "counterspell");
    const save = check(reactor.action.dc, choice.save, !!defense.metadata?.automaticFailure,
      () => roll("counter:" + actorId, caster, defense.formula, "Counterspell · " + caster.name + " CON"));
    result.attempts.push({ actorId, slot, save });
    if (!save.passed) { result.countered = true; break; }
  }

  spend(caster.id, result.countered ? context.action.use(review.aim.slot, now, false) : context.use);
  let tracker: Combat | undefined;
  if (!result.countered && review.directed) {
    tracker = resolveSpellStrikes({ store, entry, context, rulings, now, rolls, changed, costs, result });
  } else if (!result.countered && context.profile.onCast !== "none") {
    const outcome = resolveAreaDamage(store, entry, context, rulings, changed, roll, now, context.profile.half || context.potent);
    result.damage = outcome.damage;
    if (review.components) result.components = outcome.parts;
    result.impacts = outcome.impacts;
    tracker = outcome.combat;
    const { condition } = context.profile;
    if (condition) tracker = applySpellCondition({ actors: context.actors, inventory, changed }, {
      impacts: outcome.impacts, condition, dc: review.dc, combat: context.combat, tracker, now,
      cast: { spellId: context.profile.id, name: context.spell.name, rollId: context.action.rollId, casterId: caster.id,
        startedAt: changed.has(caster.id) ? concentrationOn(changed.get(caster.id)!, context.spell.id) : undefined },
    });
    if (context.profile.homebrew) tracker = applyHomebrewAftermath({ actors: context.actors, inventory, changed }, {
      impacts: outcome.impacts, spell: context.spell, casterId: caster.id, rollId: context.action.rollId, dc: review.dc,
      combat: context.combat, tracker, now, startedAt: changed.has(caster.id) ? concentrationOn(changed.get(caster.id)!, context.spell.id) : undefined,
    });
    if (context.profile.id === "thunderwave") {
      const { scene, casterToken } = context;
      pushSpellTargets(scene, store.state.tokens.filter(row => row.sceneId === scene.id), tokenCenter(casterToken), 10, outcome.impacts,
        new Map(review.targets.map(row => [row.actorId, row.tokenId])));
    }
    if (context.profile.id === "sunburst") {
      for (const hit of outcome.impacts) {
        if (!hit.save || hit.save.passed) continue;
        const target = changed.get(hit.actorId) ?? context.actors.get(hit.actorId)!;
        // An unconscious character at 0 HP still makes Sunburst's end-of-turn saves.
        if (fallen(target)) continue;
        const update = dnd5eSrdSunburstBlindness(target, inventory.get(hit.actorId) ?? [], review.dc, tracker ?? context.combat, now);
        hit.condition = update.status;
        if (update.status !== "blinded" || !context.combat) continue;
        changed.set(hit.actorId, { ...target, data: update.data });
        tracker ??= structuredClone(context.combat);
        for (const condition of update.conditions) syncDnd5eSrdResolvedConditionToCombat(tracker, condition);
      }
    }
  }
  if (applyingReview && hashStableJson(result) !== hashStableJson(entry.review.result)) throw changedSpell();
  return { result, costs, actors: [...changed.values()], combat: tracker, used, dice };
}

/** Shared consequences for the original cast and later combat-area contacts.
 * A hazard has no caster. Never attribute those damage dice to a recipient. */
export function resolveAreaDamage(
  store: StateStore, entry: Pick<StoredAreaSpell, "campaignId" | "spellName">,
  context: Pick<AreaSpellContext, "actors" | "inventory" | "combat"> & { review: DamageReview; caster?: Actor },
  rulings: AreaSpellRulings, changed: Map<string, Actor>, roll: ReturnType<typeof castDice>["roll"], now: string, half: boolean,
) {
  const { actors, inventory, combat, review } = context;
  // Each component is rolled once for the whole area. Save reductions round
  // down per type before resistance. One hit checks concentration on the sum.
  // Webs and grease only ask for the save.
  const parts = (review.components ?? [review]).map(({ formula, damageType }) => ({
    damageType, amount: formula === "0" ? 0 : rulings.components?.find(part => part.damageType === damageType)?.amount ?? rulings.damage ??
      roll(review.components ? "damage:" + damageType : "damage", context.caster, formula, entry.spellName + " · " + damageType),
  }));
  const damage = parts.reduce((sum, part) => sum + part.amount, 0);
  if (parts.some(part => !Number.isSafeInteger(part.amount) || part.amount < 0) || damage > 9999) {
    throw new AreaSpellError("Review the spell damage roll or supply a whole amount.");
  }
  const hits: DamageBatchHit[] = [];
  const checks = new Map<string, Pick<AreaSpellImpact, "save" | "cover" | "incoming">>();
  for (const target of review.targets) {
    const { actorId } = target;
    const actor = actors.get(actorId)!;
    const ruling = rulings.targets?.find(row => row.actorId === actorId);
    const cover = ruling?.cover ?? target.cover;
    if (ruling?.exclude || cover === "total") continue;
    validateSpellSheet(actor, inventory.get(actorId) ?? []);
    const bonus = !target.ignoresPartialCover && review.ability === "dexterity" && cover !== "none" ? dnd5eSrdCoverBonus(cover).dexteritySaveBonus : 0;
    const formula = target.saveFormula;
    if (!formula) throw changedSpell();
    const save = review.ability === "automatic" ? undefined : check(review.dc, ruling?.save, !!target.automaticFailure, () =>
      roll("save:" + actorId, actor, formula, entry.spellName + " · " + actor.name + " save") + bonus);
    const components = parts.map(({ damageType, amount }) => ({
      damageType,
      amount: ruling?.save === "sculpt" ? 0 : ruling?.components?.find(part => part.damageType === damageType)?.amount ??
        ruling?.damage ?? (save ? afterSave(half, target, amount, save.passed) : amount),
    }));
    const incoming = components.reduce((sum, part) => sum + part.amount, 0);
    if (incoming > 9999) throw new AreaSpellError("Enter total damage up to 9999 before defenses.");
    checks.set(actorId, { ...(save && { save }), cover, incoming });
    hits.push({ actorId, components, concentration: ruling?.concentration });
  }
  const state = { ...store.state, actors: store.state.actors.map(actor => changed.get(actor.id) ?? actor) };
  const batch = resolveDamageBatch({
    state, hits, campaignId: entry.campaignId, combat, now,
    rollSave: (actor, save) => roll("focus:" + actor.id, actor, save.formula, entry.spellName + " · " + actor.name + " concentration"),
  });
  for (const actor of batch.actors) changed.set(actor.id, actor);
  const impacts = batch.outcomes.map(hit => spellImpact(hit, checks.get(hit.actorId)!));
  return { damage, parts, impacts, combat: batch.combat };
}
