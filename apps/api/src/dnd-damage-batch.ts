import type { Actor, Combat, EngineState, Item } from "@open-tabletop/core";
import {
  applyDnd5eSrdDamageComponents, dnd5eSrdConcentrationCheck, endDnd5eSrdConcentration,
  resolveDnd5eSrdConcentrationDamage, type Dnd5eSrdDamageComponent, type Dnd5eSrdDamageResolution, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { syncCombatDefeatedFromActorIds, syncDnd5eSrdEffectLifecycleToCombat } from "./combat-actor-sync.js";
import { dndControlledCreatureEntries } from "./dnd-controlled-creatures.js";
import { isRecord } from "./route-input.js";

export interface DamageBatchHit {
  actorId: string;
  components: readonly Dnd5eSrdDamageComponent[];
  criticalHit?: boolean;
  concentration?: "success" | "failure";
}

export interface DamageBatchOutcome extends Omit<Dnd5eSrdDamageResolution, "lifecycle"> {
  actorId: string;
  lifecycle?: Dnd5eSrdDamageResolution["lifecycle"];
  concentration?: { passed: boolean; dc?: number; total?: number; automatic?: boolean };
  linkedActorIds?: string[];
}

interface Batch {
  state: Readonly<EngineState>;
  campaignId: string;
  hits: readonly DamageBatchHit[];
  combat?: Combat;
  now: string;
  rollSave(actor: Actor, roll: QuickRoll, dc: number): number;
}

function concentrationResult(actor: Actor, items: Item[], damage: number, hit: DamageBatchHit, batch: Batch) {
  const check = damage > 0 ? resolveDnd5eSrdConcentrationDamage(actor, damage, undefined, batch.now) : undefined;
  const dc = check?.pendingSave?.dc;
  if (dc === undefined) {
    if (hit.concentration) throw new Error("This hit no longer needs a concentration save.");
    return check?.condition ? { passed: false, automatic: true } : undefined;
  }
  if (hit.concentration) return { dc, passed: hit.concentration === "success" };
  const roll = dnd5eSrdConcentrationCheck(actor, damage, items);
  if (roll.metadata?.automaticFailure) return { dc, passed: false, automatic: true };
  const total = batch.rollSave(actor, roll, dc);
  if (!Number.isSafeInteger(total)) throw new Error("A concentration save must have a whole-number total.");
  return { total, dc, passed: total >= dc };
}

/** Pure, simultaneous damage. Resolve all the saves and defenses first, then
 * remove any broken concentration and linked effects from those staged sheets.
 * The caller verifies access to every changed actor and owns revisions and undo. */
export function resolveDamageBatch(batch: Batch): { actors: Actor[]; combat?: Combat; outcomes: DamageBatchOutcome[] } {
  const { state, campaignId, hits, combat, now } = batch;
  if (combat && (combat.campaignId !== campaignId || !combat.active)) throw new Error("Review the active combat before applying damage.");
  const recipients = new Set(hits.map(hit => hit.actorId));
  if (recipients.size !== hits.length) throw new Error("Combine all damage components for each character into a single hit.");
  const roster = new Map(state.actors.filter(actor => actor.campaignId === campaignId && actor.systemId === "dnd-5e-srd")
    .map(actor => [actor.id, actor]));
  const inventory = new Map<string, Item[]>();
  for (const item of state.items) {
    if (item.campaignId !== campaignId || !item.actorId || !recipients.has(item.actorId)) continue;
    const items = inventory.get(item.actorId) ?? [];
    items.push(item);
    inventory.set(item.actorId, items);
  }
  const changed = new Map<string, Actor>();
  const outcomes: DamageBatchOutcome[] = [];
  for (const hit of hits) {
    const actor = roster.get(hit.actorId);
    if (!actor) throw new Error("The damage target must be a D&D character in this campaign.");
    const hp = actor.data.hp;
    if (!isRecord(hp) || typeof hp.current !== "number" || !Number.isSafeInteger(hp.current) || hp.current < 0 ||
        typeof hp.max !== "number" || !Number.isSafeInteger(hp.max) || hp.max <= 0 || hp.current > hp.max) {
      throw new Error("Check the target's current and maximum hit points before applying damage.");
    }
    if (actor.data.lifeState === "dead" || actor.data.lifeState === "defeated" ||
        (Array.isArray(actor.data.conditions) && actor.data.conditions.some(row => row === "dead" || (isRecord(row) && row.id === "dead")))) {
      throw new Error("Exclude characters who are already dead or defeated before applying damage.");
    }
    const items = inventory.get(actor.id) ?? [];
    const { damaged, result } = applyDnd5eSrdDamageComponents(actor, items, hit.components, { criticalHit: hit.criticalHit, now });
    const { lifecycle, ...impact } = result;
    const updated = { ...actor, data: damaged };
    const concentration = concentrationResult(updated, items, result.totalDamage, hit, batch);
    outcomes.push({ actorId: actor.id, ...impact, ...(result.totalDamage ? { lifecycle } : {}), ...(concentration && { concentration }) });
    if (result.totalDamage) changed.set(actor.id, updated);
  }

  const damageIds = [...changed.keys()];
  const tracker = damageIds.length && combat ? structuredClone(combat) : undefined;
  let trackerChanged = false;
  const broken = outcomes.filter(row => row.concentration?.passed === false);
  if (broken.length) {
    const controlled = dndControlledCreatureEntries(state, campaignId);
    for (const outcome of broken) {
      if (controlled.some(({ record }) => record.status === "active" && record.concentration?.sourceActorId === outcome.actorId)) {
        throw new Error("End concentration in Controlled creatures to clear the linked tokens before applying this hit.");
      }
      const actors = Array.from(roster.values(), row => changed.get(row.id) ?? row);
      const lifecycle = endDnd5eSrdConcentration(actors, outcome.actorId);
      if (!lifecycle.ended) throw new Error("Concentration changed. Review these hits again.");
      for (const update of lifecycle.actorUpdates) {
        const actor = roster.get(update.actorId)!;
        changed.set(actor.id, { ...actor, data: update.after });
        if (actor.id !== outcome.actorId) (outcome.linkedActorIds ??= []).push(actor.id);
      }
      if (tracker && syncDnd5eSrdEffectLifecycleToCombat(tracker, lifecycle)) trackerChanged = true;
    }
  }
  const actors = [...changed.values()];
  if (tracker && syncCombatDefeatedFromActorIds(tracker, actors, damageIds)) trackerChanged = true;
  return { actors, ...(trackerChanged && { combat: tracker }), outcomes };
}
