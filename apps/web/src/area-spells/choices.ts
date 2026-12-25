import type {
  AreaSpellCover, AreaSpellOffer, AreaSpellReview, AreaSpellRulings, AreaSpellSlot, AreaSpellTarget, AreaSpellTargetRuling, CombatZoneSpell,
} from "@open-tabletop/api-contracts";
import { readDndMechanics } from "@open-tabletop/api-contracts/dnd-mechanics";
import { spellZoneRule, type Actor, type Item } from "@open-tabletop/core";
import { actorActionResourcePlan } from "../actor-action-resources.js";
import { slotLabel } from "../sheet-format.js";
import { mapSpellRollId, type SpellLaunch } from "./launcher.js";

const lengths: Record<number, string> = { 10: "1 minute", 100: "10 minutes", 600: "1 hour" };

/** What the table can expect from a spell that stays, in one breath. */
export function lingeringRules(spell: string | CombatZoneSpell): string | undefined {
  const rule = spellZoneRule(spell);
  if (!rule) return;
  const moments = [rule.triggers.includes("entry") && "enters", rule.triggers.includes("start") && "starts a turn there",
    rule.triggers.includes("end") && "ends a turn there"].filter(Boolean);
  return [
    rule.untilNextTurn ? "In initiative it stays until the end of the caster’s next turn."
      : (rule.concentration ? "Concentration, up to " : "Lasts ") + (lengths[rule.rounds] ?? rule.rounds + " rounds") + ".",
    moments.length > 0 && "The GM is asked to resolve it when a creature " +
      (moments.length > 1 ? moments.slice(0, -1).join(", ") + " or " + moments.at(-1) : moments[0]) + ".",
    rule.terrain && "The ground inside is difficult terrain.",
    rule.follows === "caster" && "It moves with the caster.",
    rule.follows === "summon" && "Drag its piece to move it.",
    rule.drift && "It rolls " + rule.drift + " ft away from the caster at the start of each of their turns.",
  ].filter(Boolean).join(" ");
}

export type Automation = "review" | "fast" | "manual";

export function isAutomation(value: unknown): value is Automation {
  return value === "review" || value === "fast" || value === "manual";
}

export const coverLabel: Record<AreaSpellCover, string> = {
  "none": "Clear", "half": "Half cover", "three-quarters": "¾ cover", "total": "Total cover",
};

export function spellCosts(actor: Actor, spell: Item, launch: SpellLaunch) {
  const { resourceCost } = readDndMechanics(spell.data, "data", () => {});
  if (spell.data.customContentKind === "spell" && resourceCost) {
    const pool = (actor.data.resources as Record<string, { current?: unknown; max?: unknown; label?: unknown }> | undefined)?.[resourceCost.resource];
    const left = Number(pool?.current ?? 0);
    return [{ slot: 0, empty: left < resourceCost.amount,
      label: resourceCost.amount + " " + String(pool?.label ?? resourceCost.resource) + " · " + left + "/" + Number(pool?.max ?? 0) + " left" }];
  }
  if (spell.data.level === 0) return [{ slot: 0, label: slotLabel(0), empty: false }];
  // Casting it again takes a new slot, even while the last one is still out.
  const fresh = { ...actor, data: { ...actor.data, rulesEngine: undefined } };
  const plan = actorActionResourcePlan(fresh, [spell], mapSpellRollId(spell), true, undefined, undefined, launch.quickRoll);
  if (plan.control?.kind !== "cast") return [];
  return plan.control.choices.flatMap(({ value, label, pool }): Array<{ slot: AreaSpellSlot; label: string; empty: boolean }> => {
    if (value !== "pact" && value !== "feature" && !/^[1-9]$/.test(value)) return [];
    // On a merged grant, the current sheet can provide the class spell
    // before the character reaches the level for its lineage use.
    if (value === "feature" && launch.quickRoll && !launch.quickRoll.metadata?.freeCastResource) return [];
    return [{
      slot: value === "pact" || value === "feature" ? value : Number(value), empty: pool?.current === 0,
      label: label + (pool ? " · " + pool.current + "/" + pool.max + " left" : " · check on cast"),
    }];
  });
}

export function blockedPoint(review: AreaSpellReview) {
  return review.blocked || review.distance > review.range + 1e-7;
}

export function skippedTarget(target: Pick<AreaSpellTarget, "cover">, choice: AreaSpellTargetRuling) {
  return choice.exclude || (choice.cover ?? target.cover) === "total";
}

export function replaceTarget(current: AreaSpellRulings, target: Pick<AreaSpellTarget, "actorId" | "cover">, change: Partial<AreaSpellTargetRuling>) {
  const actorId = target.actorId;
  const next = { actorId, ...current.targets?.find(row => row.actorId === actorId), ...change };
  const targets = current.targets?.filter(row => row.actorId !== actorId) ?? [];
  if (skippedTarget(target, next)) {
    delete next.strikes;
    delete next.damage;
    delete next.components;
    delete next.save;
    delete next.concentration;
  }
  if (next.save === "sculpt") {
    delete next.damage;
    delete next.components;
    delete next.concentration;
  }
  if (next.exclude || next.cover || next.save || next.damage !== undefined || next.components || next.concentration || next.strikes?.length) targets.push(next);
  return { ...current, targets };
}

export type Counter = NonNullable<AreaSpellRulings["counters"]>[number];

/** Accept new player replies without resetting other characters' choices.
 * An explicit skip wins, even if another player answers in the meantime. */
export function chosenCounters(offers: AreaSpellOffer[], explicit: Counter[], skipped: string[]) {
  const result = explicit.slice();
  for (const row of offers) {
    if (row.choice === undefined || row.choice === "pass" || skipped.includes(row.actorId) ||
        explicit.some(choice => choice.actorId === row.actorId)) continue;
    result.push({ actorId: row.actorId, slot: row.choice });
  }
  return result;
}

export function reviewProblem(review: AreaSpellReview, rulings: AreaSpellRulings, mode: Automation) {
  if (review.manualReason) return review.manualReason;
  if (blockedPoint(review) && !rulings.allowPosition) return "Allow this point with a GM ruling or cancel and aim again.";
  const targets = rulings.targets ?? [];
  const counters = rulings.counters ?? [];
  if (targets.filter(row => row.save === "sculpt").length > review.level + 1) {
    return "Sculpt Spells can protect up to " + (review.level + 1) + " creatures.";
  }
  if (targets.some(row => row.strikes?.some(shot => (shot.natural === undefined) !== (shot.total === undefined)))) {
    return "Enter both the natural d20 and total for each manual attack.";
  }
  if (mode === "manual") {
    if (counters.some(row => !row.save)) return "Enter the caster’s Constitution save against each chosen reaction.";
    const interrupted = counters.some(row => row.save === "failure");
    if (!interrupted && review.directed) {
      const darts = review.directed.unit === "dart";
      for (const target of review.targets) {
        const row = targets.find(choice => choice.actorId === target.actorId) ?? { actorId: target.actorId };
        if (skippedTarget(target, row) || (darts && (target.strike?.immune || target.strike?.shielded))) continue;
        const count = darts && !rulings.separateDarts ? 1 : target.strike?.count ?? 1;
        for (let index = 1; index <= count; index++) {
          const shot = row.strikes?.find(choice => choice.index === index);
          if (darts && shot?.damage === undefined) return "Enter the damage from your dice for each dart allocation.";
          if (!darts && shot?.natural === undefined) return "Enter a d20 and total for each attack.";
        }
      }
    }
    if (!interrupted && !review.directed) {
      const harmless = review.formula === "0", automatic = review.ability === "automatic";
      if (!harmless && (review.components ? review.components.some(part => !rulings.components?.some(row => row.damageType === part.damageType))
        : rulings.damage === undefined)) return "Enter shared damage from your dice.";
      if (!automatic && review.targets.some(target => {
        const row = targets.find(choice => choice.actorId === target.actorId) ?? { actorId: target.actorId };
        return !target.automaticFailure && !skippedTarget(target, row) && !row.save;
      })) return "Choose a save outcome for every affected creature.";
    }
  }
  if (rulings.note?.trim()) return;
  if (review.counters.some(row => row.player && row.choice !== "pass" && !counters.some(reaction => reaction.actorId === row.actorId))) {
    return "Ask eligible players, wait for a reply or explain any skipped reactions in a GM note.";
  }
  return rulingProblem(rulings);
}

export function rulingProblem(rulings: AreaSpellRulings) {
  if (rulings.note?.trim()) return;
  const targets = rulings.targets ?? [];
  if (rulings.allowPosition || rulings.damage !== undefined || rulings.components || rulings.counters?.some(choice => choice.save) ||
      targets.some(row => row.exclude || row.cover || (row.save && row.save !== "sculpt") || row.damage !== undefined || row.components || row.concentration || row.strikes?.length)) {
    return "Record a short GM note for manual rolls or rulings.";
  }
}
