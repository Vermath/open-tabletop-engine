import type { AreaSpellCover, AreaSpellResult, AreaSpellReview, AreaSpellRulings, AreaSpellStrike } from "@open-tabletop/api-contracts";
import type { Actor, StoredAreaSpell } from "@open-tabletop/core";
import {
  dnd5eSrdCloseHitsCritical, dnd5eSrdCoverBonus, dnd5eSrdCriticalDamageFormula, dnd5eSrdCriticalHitsBecomeNormalHits,
  dnd5eSrdNaturalD20FromRollTerms, dnd5eSrdResolvedAttacks, previewDnd5eSrdSpellHelper, withoutSpentDnd5eRiders,
} from "@open-tabletop/system-sdk";
import { AreaSpellError, fallen, spellImpact, validateSpellSheet } from "./area-spell-actions.js";
import type { AreaSpellContext } from "./area-spell-context.js";
import type { AreaResolution, castDice } from "./area-spell-resolution.js";
import { applySpellRider } from "./spell-aftermath.js";
import { resolveDamageBatch, type DamageBatchHit } from "./dnd-damage-batch.js";
import type { StateStore } from "./store.js";

export function validateStrikeRulings(
  directed: AreaSpellReview["directed"], prior: AreaSpellReview["result"], rulings: AreaSpellRulings, targets: AreaSpellReview["targets"],
) {
  const { shields = [], targets: choices = [], separateDarts } = rulings;
  if (!directed) {
    if (shields.length || separateDarts !== undefined || choices.some(choice => choice.strikes?.length)) {
      throw new AreaSpellError("Use attack rulings only for directed spells.");
    }
    return;
  }
  const darts = directed.unit === "dart";
  if ((!darts && separateDarts !== undefined) || rulings.damage !== undefined ||
      choices.some(row => row.save || row.concentration || row.damage !== undefined)) {
    throw new AreaSpellError("Record each attack or dart allocation separately.");
  }
  if (new Set(shields.map(row => row.actorId)).size !== shields.length) throw new AreaSpellError("Each target can react once.");
  for (const { actorId, slot } of shields) {
    const offer = directed.shields.find(row => row.actorId === actorId);
    if (!prior?.shieldTargets?.includes(actorId) || !offer?.slots.includes(slot) || (offer.player && offer.choice !== slot)) {
      throw new AreaSpellError("Review the hit and confirm an available Shield payment with its owner.");
    }
  }
  for (const { actorId, strikes = [] } of choices) {
    const count = darts && !separateDarts ? 1 : targets.find(target => target.actorId === actorId)?.strike?.count ?? 0;
    if (new Set(strikes.map(row => row.index)).size !== strikes.length || strikes.some(row => row.index > count ||
        (row.natural !== undefined) !== (row.total !== undefined) || (darts && row.natural !== undefined))) {
      throw new AreaSpellError("Use one ruling per attack. Include both the natural d20 and its total for a manual attack.");
    }
  }
}

interface Input {
  store: StateStore;
  entry: StoredAreaSpell;
  context: AreaSpellContext;
  rulings: AreaSpellRulings;
  now: string;
  rolls: ReturnType<typeof castDice>;
  changed: Map<string, Actor>;
  costs: AreaResolution["costs"];
  result: AreaSpellResult;
}

/** Defense choices are applied to a fresh copy of the same attacks. The first
 * hit can trigger Shield. Its bonus then protects against every later ray. */
export function resolveSpellStrikes({ store, entry, context, rulings, now, rolls, changed, costs, result }: Input) {
  const { review, defenders, caster, inventory } = context;
  const darts = review.directed!.unit === "dart";
  const grouped = darts && !rulings.separateDarts;
  if (darts && entry.review.result && !!entry.review.rulings?.separateDarts !== !!rulings.separateDarts) {
    throw new AreaSpellError("Choose how to group darts before rolling.");
  }
  const dartFormulas = grouped ? previewDnd5eSrdSpellHelper({
    spell: { ...context.spell, id: context.profile.id }, casterActorId: caster.id, slotLevel: review.level,
    targetActorIds: review.targets.map(row => row.actorId),
    options: { dartAssignments: Object.fromEntries(review.targets.map(row => [row.actorId, row.strike!.count])) },
  }).rolls : [];
  const chosen = rulings.shields ?? [];
  const eligible: string[] = [];
  const strikes: AreaSpellStrike[] = [];
  let combat = context.combat;
  type Hit = DamageBatchHit & { cover: AreaSpellCover; strikeIndex: number; incoming: number };
  const simultaneous: Hit[] = [];
  const apply = (hits: Hit[]) => {
    const batch = resolveDamageBatch({
      state: { ...store.state, actors: store.state.actors.map(a => changed.get(a.id) ?? a) },
      campaignId: entry.campaignId, combat, now, hits,
      rollSave: (recipient, save) => {
        const index = hits.find(row => row.actorId === recipient.id)!.strikeIndex;
        return rolls.roll("focus:" + recipient.id + ":" + index + ":" + save.formula, recipient, save.formula,
          entry.spellName + " · " + recipient.name + " · " + index + " concentration");
      },
    });
    if (batch.combat) combat = batch.combat;
    for (const update of batch.actors) changed.set(update.id, update);
    for (const outcome of batch.outcomes) {
      const { cover, strikeIndex, incoming } = hits.find(row => row.actorId === outcome.actorId)!;
      result.impacts.push(spellImpact(outcome, { strikeIndex, cover, incoming }));
    }
  };
  let empowered = review.empoweredBonus ?? 0;
  const reactors = new Set(result.attempts.map(row => row.actorId));
  for (const { actorId, slot } of chosen) {
    const defender = defenders.get(actorId);
    if (!defender || reactors.has(actorId)) throw new AreaSpellError("A creature can only use one reaction.");
    const use = defender.action.use(slot, now);
    changed.set(actorId, use.actor);
    costs.push({ actorId, cost: use.cost });
  }
  for (const target of review.targets) {
    const { actorId } = target;
    const actor = context.actors.get(actorId)!;
    const assignment = target.strike!;
    const items = inventory.get(actorId) ?? [];
    const ruling = rulings.targets?.find(row => row.actorId === actorId);
    const cover = ruling?.cover ?? target.cover;
    const count = grouped ? 1 : assignment.count;
    const usingShield = chosen.some(row => row.actorId === actorId);
    const normalCritical = !darts && dnd5eSrdCriticalHitsBecomeNormalHits(actor, items);
    validateSpellSheet(actor, items);
    for (let index = 1; index <= count; index++) {
      const strike: AreaSpellStrike = { actorId, index, count: grouped ? assignment.count : 1, outcome: "skipped" };
      strikes.push(strike);
      const override = ruling?.strikes?.find(row => row.index === index);
      if (ruling?.exclude || cover === "total" || fallen(changed.get(actorId) ?? actor)) continue;
      if (assignment.immune) { strike.outcome = "immune"; continue; }
      if (darts && assignment.shielded) { strike.outcome = "shielded"; continue; }
      const key = actorId + ":" + index;
      const label = entry.spellName + " · " + actor.name + " · " + index;
      let critical = false;
      let missed = false;
      let shieldsHit = darts;
      if (!darts) {
        const formula = index > 1 ? assignment.laterFormula ?? assignment.formula! : assignment.formula!;
        const attack = override?.natural === undefined ? rolls.recordRoll("attack:" + key, caster, formula, label + " attack") : undefined;
        const natural = attack ? dnd5eSrdNaturalD20FromRollTerms(attack.terms) : override!.natural;
        if (!natural) throw new AreaSpellError("Choose an attack with one kept d20.");
        const total = attack?.total ?? override!.total!;
        const baseAC = assignment.ac! + (cover === "none" ? 0 : dnd5eSrdCoverBonus(cover).acBonus);
        const ac = baseAC + (usingShield && eligible.includes(actorId) ? 5 : 0);
        const outcome = (armorClass: number) => dnd5eSrdResolvedAttacks(context.action.roll, [{
          actorId, rollTotal: total, naturalD20: natural, armorClass, criticalHitsBecomeNormalHits: normalCritical,
          criticalOnHit: dnd5eSrdCloseHitsCritical(changed.get(actorId) ?? actor, assignment.distance),
        }])[0]!.criticalOutcome;
        const initial = outcome(baseAC);
        Object.assign(strike, { natural, total, ac, ...(attack && { formula }) });
        missed = initial.outcome === "miss";
        if (!missed && usingShield) strike.ac = baseAC + 5;
        shieldsHit = !missed && usingShield && outcome(baseAC + 5).outcome === "miss";
        critical = initial.finalCritical && !shieldsHit;
      }
      if (!darts) {
        const struck = changed.get(actorId) ?? actor;
        const data = withoutSpentDnd5eRiders(struck.data);
        if (data !== struck.data) changed.set(actorId, { ...struck, data });
      }
      if (!missed && defenders.has(actorId) && !reactors.has(actorId) && !eligible.includes(actorId)) eligible.push(actorId);
      const avoided = missed || (usingShield && shieldsHit);
      strike.outcome = missed ? "miss" : avoided ? "shielded" : critical ? "critical-hit" : "hit";
      // A Potent Cantrip miss remains a miss for hit triggers and Shield.
      if (avoided && !review.potent) continue;
      const formula = grouped ? dartFormulas.find(row => row.targetActorId === actorId)?.formula :
        critical ? dnd5eSrdCriticalDamageFormula(review.formula) : review.formula;
      if (!formula) throw new AreaSpellError("Review the dart assignments.");
      // Keep only the dice in the cache. If Shield redirects the first hit,
      // the next die is still its original value, with the one bonus applied.
      if (override?.damage === undefined) strike.damageFormula = formula + (empowered ? "+" + empowered : "");
      const raw = override?.damage ?? Math.max(0, rolls.roll("damage:" + key + ":" + formula, caster, formula, label + " damage") + empowered);
      empowered = 0;
      const incoming = avoided ? Math.floor(raw / 2) : raw;
      if (!Number.isSafeInteger(incoming) || incoming > 9999) throw new AreaSpellError("Review the damage die or use a whole amount.");
      const hit: Hit = {
        actorId, components: [{ damageType: review.damageType, amount: incoming }], criticalHit: critical,
        concentration: override?.concentration, strikeIndex: index, cover, incoming,
      };
      if (grouped) simultaneous.push(hit);
      else {
        apply([hit]);
        if (!avoided) combat = applySpellRider({ actors: context.actors, inventory, changed }, result.impacts.at(-1)!,
          { spellId: context.profile.id, name: context.spell.name, rollId: context.action.rollId, casterId: caster.id }, combat, now);
      }
    }
  }
  if (chosen.some(row => !eligible.includes(row.actorId))) throw new AreaSpellError("Clear Shield for a creature no longer hit.");
  if (simultaneous.length) apply(simultaneous);
  result.strikes = strikes;
  result.shieldTargets = eligible;
  result.shields = chosen;
  return combat !== context.combat ? combat : undefined;
}
