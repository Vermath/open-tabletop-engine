import type { AreaSpellImpact, VisionPoint } from "@open-tabletop/api-contracts";
import { pushedAway, tokenCenter, type Actor, type Combat, type DndRulesMutation, type Item, type Scene, type Token } from "@open-tabletop/core";
import {
  applyDnd5eSrdHomebrewEffects, dnd5eSrdConditionImmunities, withDnd5eConcentrationTargets, withDnd5eSpellCondition, withDnd5eSpellRider, withoutSpentDnd5eRiders, type Dnd5eSpellCast,
} from "@open-tabletop/system-sdk";
import { fallen } from "./area-spell-actions.js";
import { syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

/** Sheets as they stand partway through a spell. Nothing here is saved until the whole result is. */
export interface SpellSheets {
  actors: ReadonlyMap<string, Actor>;
  inventory: ReadonlyMap<string, Item[]>;
  changed: Map<string, Actor>;
}

function track(combat: Combat | undefined, tracker: Combat | undefined, actorId: string, conditionId: string) {
  if (!combat) return tracker;
  const next = tracker ?? structuredClone(combat);
  syncDnd5eSrdResolvedConditionToCombat(next, { actorId, operation: "apply", conditionId });
  return next;
}

const immunities = ({ inventory }: SpellSheets, actor: Actor) => dnd5eSrdConditionImmunities(actor, inventory.get(actor.id) ?? []);

/** Ray of Frost, Guiding Bolt and the like. `combat` is the tracker as changed so far. */
export function applySpellRider(sheets: SpellSheets, impact: AreaSpellImpact, cast: Dnd5eSpellCast, combat: Combat | undefined, now: string): Combat | undefined {
  const target = sheets.changed.get(impact.actorId) ?? sheets.actors.get(impact.actorId);
  if (!target || fallen(target)) return combat;
  const rider = withDnd5eSpellRider(target, cast, immunities(sheets, target), combat, now);
  if (!rider) return combat;
  impact.note = rider.note;
  if (rider.data === target.data) return combat;
  sheets.changed.set(target.id, { ...target, data: rider.data });
  return rider.condition ? track(combat, undefined, target.id, rider.condition) : combat;
}

/** Guiding Bolt lights up the target for one attack. Making that attack uses it
 * up, hit or miss, whoever made it and whether or not they may edit the target. */
export function spendAttackRiders(store: StateStore, campaignId: string, metadata: Record<string, unknown>, targetActorIds: readonly string[]) {
  const actors: Actor[] = [];
  const spent: NonNullable<DndRulesMutation["spentRiders"]> = [];
  if (metadata.effectKind !== "attack") return { actors, spent };
  for (const actor of store.state.actors) {
    if (actor.campaignId !== campaignId || !targetActorIds.includes(actor.id)) continue;
    const data = withoutSpentDnd5eRiders(actor.data);
    if (data === actor.data) continue;
    const kept = activeEffects(data);
    spent.push(...activeEffects(actor.data).filter((effect) => !kept.includes(effect)).map((effect) => ({ actorId: actor.id, effect })));
    actor.data = data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    actors.push(actor);
  }
  return { actors, spent };
}

/** An undone attack was never made, so the bonus waits for the next one. Whoever may
 * undo the attack may do this too, just as making it needed no rights over the target. */
export function restoreSpentRiders(store: StateStore, { campaignId, spentRiders }: DndRulesMutation): Actor[] {
  const changed = new Set<Actor>();
  for (const { actorId, effect } of spentRiders ?? []) {
    const actor = store.state.actors.find((row) => row.id === actorId && row.campaignId === campaignId);
    const combat = store.state.combats.find((row) => row.active && row.campaignId === campaignId && row.combatants.some((member) => member.actorId === actorId));
    // It may have run out in the meantime.
    if (!actor || !combat || combat.round > Number(effect.expiresAtRound)) continue;
    const effects = activeEffects(actor.data);
    if (effects.some((row) => row.id === effect.id)) continue;
    const rules = isRecord(actor.data.rulesEngine) ? actor.data.rulesEngine : {};
    actor.data = { ...actor.data, rulesEngine: { ...rules, activeEffects: [...effects, structuredClone(effect)] } };
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    changed.add(actor);
  }
  return [...changed];
}

function activeEffects(data: Record<string, unknown>): Record<string, unknown>[] {
  const effects = isRecord(data.rulesEngine) ? data.rulesEngine.activeEffects : undefined;
  return Array.isArray(effects) ? effects : [];
}

/** The same, while the attack's other changes are still waiting to be saved. */
export function withSpentRiders(actors: Actor[], target: Actor): Actor[] {
  const current = actors.find((row) => row.id === target.id) ?? target;
  const data = withoutSpentDnd5eRiders(current.data);
  return data === current.data ? actors : [...actors.filter((row) => row.id !== target.id), { ...current, data }];
}

/** Everyone who failed is held or knocked down. A held creature stays linked to
 * the caster's concentration, so it goes free the moment that ends. */
export function applySpellCondition(sheets: SpellSheets, input: {
  impacts: AreaSpellImpact[]; condition: "restrained" | "prone"; cast: Dnd5eSpellCast & { startedAt?: string }; dc: number;
  combat?: Combat; tracker?: Combat; now: string;
}): Combat | undefined {
  const { impacts, condition, cast, combat, now } = input;
  let { tracker } = input;
  const held: string[] = [];
  for (const impact of impacts) {
    if (!impact.save || impact.save.passed) continue;
    const target = sheets.changed.get(impact.actorId) ?? sheets.actors.get(impact.actorId);
    if (!target || fallen(target)) continue;
    const result = withDnd5eSpellCondition(target, cast, condition, immunities(sheets, target), now);
    impact.condition = result.status;
    if (result.status === "immune") continue;
    if (condition === "restrained") impact.note = `An action and a DC ${input.dc} Strength (Athletics) check breaks free`;
    if (cast.startedAt) held.push(target.id);
    if (result.data !== target.data) sheets.changed.set(target.id, { ...target, data: result.data });
    if (result.added) tracker = track(combat, tracker, target.id, condition);
  }
  const caster = sheets.changed.get(cast.casterId) ?? sheets.actors.get(cast.casterId);
  if (caster && held.length) sheets.changed.set(caster.id, { ...caster, data: withDnd5eConcentrationTargets(caster.data, held) });
  return tracker;
}

/** Conditions, bonuses and penalties written into a campaign spell or ability. */
export function applyHomebrewAftermath(sheets: SpellSheets, input: {
  impacts: AreaSpellImpact[]; spell: Item; casterId: string; rollId: string; dc: number; startedAt?: string;
  combat?: Combat; tracker?: Combat; now: string;
}): Combat | undefined {
  const { impacts, spell, casterId, rollId, dc, startedAt, combat, now } = input;
  let { tracker } = input;
  const held: string[] = [];
  for (const impact of impacts) {
    const target = sheets.changed.get(impact.actorId) ?? sheets.actors.get(impact.actorId);
    if (!target || fallen(target)) continue;
    const applied = applyDnd5eSrdHomebrewEffects(target, sheets.inventory.get(target.id) ?? [], spell,
      { actorId: casterId, rollId, dc, saved: impact.save?.passed, startedAt }, tracker ?? combat, now);
    if (!applied) continue;
    if (applied.note) impact.note = applied.note.slice(0, 300);
    if (JSON.stringify(applied.data) !== JSON.stringify(target.data)) {
      sheets.changed.set(target.id, { ...target, data: applied.data });
      if (startedAt) held.push(target.id);
    }
    if (!combat) continue;
    for (const condition of applied.conditions) {
      tracker ??= structuredClone(combat);
      syncDnd5eSrdResolvedConditionToCombat(tracker, condition);
    }
  }
  const caster = sheets.changed.get(casterId) ?? sheets.actors.get(casterId);
  if (caster && held.length) sheets.changed.set(caster.id, { ...caster, data: withDnd5eConcentrationTargets(caster.data, held) });
  return tracker;
}

/** Whoever stands furthest out goes first, so a crowd doesn't jam against itself. */
export function pushSpellTargets(
  scene: Scene, tokens: readonly Token[], from: VisionPoint, feet: number, impacts: AreaSpellImpact[], pieces: ReadonlyMap<string, string>,
) {
  let current = [...tokens];
  const away = (token: Token) => { const at = tokenCenter(token); return Math.hypot(at.x - from.x, at.y - from.y); };
  const rows = impacts.flatMap((impact) => {
    const token = current.find((row) => row.id === pieces.get(impact.actorId));
    return impact.save && !impact.save.passed && token && !token.locked ? [{ impact, token }] : [];
  }).sort((a, b) => away(b.token) - away(a.token));
  for (const { impact, token } of rows) {
    const next = pushedAway(scene, token, from, feet, current);
    if (!next) continue;
    impact.pushed = next;
    current = current.map((row) => row.id === token.id ? { ...row, x: next.x, y: next.y } : row);
  }
}
