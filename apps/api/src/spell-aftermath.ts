import type { AreaSpellImpact, VisionPoint } from "@open-tabletop/api-contracts";
import { pushedAway, tokenCenter, type Actor, type Combat, type Item, type Scene, type Token } from "@open-tabletop/core";
import {
  dnd5eSrdConditionImmunities, withDnd5eConcentrationTargets, withDnd5eSpellCondition, withDnd5eSpellRider, withoutSpentDnd5eRiders, type Dnd5eSpellCast,
} from "@open-tabletop/system-sdk";
import { fallen } from "./area-spell-actions.js";
import { syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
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
export function spendAttackRiders(store: StateStore, campaignId: string, metadata: Record<string, unknown>, targetActorIds: readonly string[]): Actor[] {
  if (metadata.effectKind !== "attack") return [];
  return store.state.actors.filter((actor) => {
    if (actor.campaignId !== campaignId || !targetActorIds.includes(actor.id)) return false;
    const data = withoutSpentDnd5eRiders(actor.data);
    if (data === actor.data) return false;
    actor.data = data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    return true;
  });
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
