import { dndRuleConditions, ruleStepLabel, type RuleModifier } from "@open-tabletop/api-contracts/table-rules";
import { createEvent, createId, type Actor, type Combat, type Item } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdEndShield, type RuleExpiry } from "@open-tabletop/system-sdk";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { combatantConditionBase, syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { applySystemCondition } from "./system-catalog.js";
import { ruleDigest } from "./table-rules-validation.js";
import type { RuleRuntime } from "./table-rules.js";

function effectsOf(data: Actor["data"]) {
  const rules = isRecord(data.rulesEngine) ? data.rulesEngine : {};
  return { rules, effects: Array.isArray(rules.activeEffects) ? rules.activeEffects : [] };
}
const names = (value: unknown) => typeof value === "string" ? value : isRecord(value) ? value.id : undefined;
const owns = (effect: unknown, id: string) => isRecord(effect) && Array.isArray(effect.ownedConditionIds) && effect.ownedConditionIds.includes(id);

export interface ApplyModifier {
  actor: Actor;
  items: Item[];
  /** Tracker copy for this transaction. */
  combat: Combat;
  modifier: RuleModifier;
  expiry: RuleExpiry;
  ruleId: string;
  index: number;
  now: string;
}

/** Multiple hits renew the same modifier. Different rules and other effects keep their own expiry. */
export function withRuleModifier({ actor, items, combat, modifier, expiry, ruleId, index, now }: ApplyModifier): Actor["data"] {
  const dnd = actor.systemId === DND_5E_SRD_SYSTEM_ID;
  if (!dnd && modifier.kind !== "condition") throw new Error("This game system does not automate that modifier.");
  if (!combat.combatants.some((entry) => entry.actorId === actor.id)) throw new Error("Add the recipient to combat before applying a duration.");
  let data = actor.data;
  const { rules, effects } = effectsOf(data);
  const key = ruleDigest([ruleId, index, modifier]);
  const keep = effects.filter((effect) => !isRecord(effect) || effect.kind !== "tableModifier" || effect.key !== key);
  if (keep.length >= 256) throw new Error("Resolve active effects on this character first.");
  const id = createId("modifier");
  const effect: Record<string, unknown> = {
    id, key, kind: "tableModifier", label: ruleStepLabel(modifier), modifier: { ...modifier }, appliedAt: now,
    // An affected player should not learn a hidden combatant's id, the GM's text or a private rule id.
    ruleExpiry: {
      combatId: expiry.combatId, timing: expiry.timing,
      ...(expiry.round !== undefined && { round: expiry.round }),
      ...(expiry.anchorActorId && { anchor: ruleDigest([id, expiry.anchorActorId]) }),
    },
  };
  if (modifier.kind === "resistance") effect.resistance = [modifier.damageType];
  if (modifier.kind === "condition") {
    const condition = modifier.condition.toLowerCase();
    if (dnd && !dndRuleConditions.some((id) => id === condition)) {
      throw new Error("Choose a supported temporary condition. Handle unconsciousness or incapacitation with the full condition controls.");
    }
    const current = Array.isArray(data.conditions) && data.conditions.find((entry) => names(entry) === condition);
    const owned = current && effects.some((entry) => owns(entry, condition) &&
      isRecord(entry) && entry.kind === "tableModifier" && isRecord(current) && current.appliedAt === entry.conditionAt);
    if (!current || owned) {
      if (!current) data = applySystemCondition(actor, condition, now, { items });
      effect.ownedConditionIds = [condition];
      effect.conditionAt = owned && isRecord(current) ? current.appliedAt : now;
      syncDnd5eSrdResolvedConditionToCombat(combat, { actorId: actor.id, operation: "apply", conditionId: condition });
    } else {
      // A condition applied manually or by another spell cannot become ours to remove later.
      return data;
    }
  }
  return { ...data, rulesEngine: { ...rules, activeEffects: [...keep, effect] } };
}

export interface TurnBoundary {
  round: number;
  actorId?: string;
}

function expires(effect: unknown, combat: Combat, before?: TurnBoundary) {
  if (!isRecord(effect) || effect.kind !== "tableModifier" || !isRecord(effect.ruleExpiry)) return false;
  const { combatId, round, anchor, timing } = effect.ruleExpiry;
  if (combatId !== combat.id) return false;
  if (!combat.active) return true;
  const matches = (id?: string) => id && ruleDigest([effect.id, id]) === anchor;
  if (anchor && !combat.combatants.some((row) => matches(row.actorId))) return true;
  if (timing === "combat_end" || !before || typeof round !== "number") return false;
  if (timing === "end_turn" && before.round >= round && matches(before.actorId)) return true;
  if (combat.round > round) return true;
  return combat.round === round && (timing === "start_round" ||
    (timing === "start_turn" && matches(combat.combatants[combat.turnIndex]?.actorId)));
}

/** Expiry is part of the original effect. It is independent of later rule edits, deletion or pause. */
export function expireRuleModifiers(runtime: RuleRuntime, combat: Combat, before?: TurnBoundary) {
  const { store, broadcast } = runtime;
  const changed: Actor[] = [];
  let trackerChanged = false;
  for (const actor of store.state.actors) {
    if (actor.campaignId !== combat.campaignId || !isRecord(actor.data.rulesEngine)) continue;
    const next = dnd5eSrdEndShield(actor, combat);
    const { rules, effects } = effectsOf(next.data);
    const due = effects.filter((effect) => expires(effect, combat, before));
    if (!due.length && next === actor) continue;
    const remaining = effects.filter((effect) => !due.includes(effect));
    let data: Actor["data"] = due.length ? { ...next.data, rulesEngine: { ...rules, activeEffects: remaining } } : next.data;
    for (const effect of due) {
      if (!isRecord(effect) || !Array.isArray(effect.ownedConditionIds) || !Array.isArray(data.conditions)) continue;
      for (const id of effect.ownedConditionIds) {
        if (typeof id !== "string" || remaining.some((entry) => owns(entry, id))) continue;
        const conditions: unknown[] = Array.isArray(data.conditions) ? data.conditions : [];
        const keep = conditions.filter((entry) => !isRecord(entry) || entry.id !== id || !entry.appliedAt || entry.appliedAt !== effect.conditionAt);
        if (conditions.length === keep.length) continue;
        data = { ...data, conditions: keep };
        for (const row of combat.combatants) if (row.actorId === actor.id && row.conditions) {
          const rest = row.conditions.filter((entry) => combatantConditionBase(entry).toLowerCase() !== id);
          if (rest.length !== row.conditions.length) { row.conditions = rest; trackerChanged = true; }
        }
      }
    }
    actor.data = data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    changed.push(actor);
  }
  if (!changed.length) return;
  if (trackerChanged) combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
  store.save();
  for (const actor of changed) broadcastActorUpdated(broadcast, actor);
  if (trackerChanged && combat.active) broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
}
