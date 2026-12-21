import type { GameRuleTrigger } from "@open-tabletop/api-contracts/table-rules";
import type { EngineState, StoredTableRules } from "@open-tabletop/core";
import { dnd5eSrdActionItem } from "@open-tabletop/system-sdk";
import { isRecord } from "./route-input.js";
import { ruleDigest } from "./table-rules-validation.js";

/** Only explicit, same-campaign links travel with a selection of rule drafts.
 * A rule that can fire on any actor never pulls the entire roster into an export. */
export function linkedRuleItem(data: EngineState, campaignId: string, trigger: GameRuleTrigger) {
  const source = data.actors.find((actor) => actor.campaignId === campaignId && actor.id === trigger.actorId);
  if (!source) return;
  if (trigger.itemId) return data.items.find((item) => item.id === trigger.itemId && item.campaignId === campaignId && item.actorId === source.id);
  if (trigger.rollId) return dnd5eSrdActionItem(source, data.items, trigger.rollId);
}

export function linkedRuleRecords(source: EngineState, boards: StoredTableRules[]) {
  const ids = { scenes: new Set<string>(), tableClocks: new Set<string>(), actors: new Set<string>(), items: new Set<string>() };
  for (const { campaignId, rules } of boards) for (const { trigger, effects } of rules) {
    function link(kind: keyof typeof ids, id?: string) {
      if (id && source[kind].some((row) => row.campaignId === campaignId && row.id === id)) ids[kind].add(id);
    }
    if ("sceneId" in trigger) link("scenes", trigger.sceneId);
    if (trigger.kind === "clock") link("tableClocks", trigger.clockId);
    if (trigger.kind === "game") {
      link("actors", trigger.actorId);
      link("items", linkedRuleItem(source, campaignId, trigger)?.id);
    }
    link("tableClocks", effects.clockId);
    link("actors", effects.game?.actorId);
    for (const test of effects.game?.predicates ?? []) if (test.kind === "area") link("scenes", test.sceneId);
  }
  return ids;
}

/** A modifier with no combat to expire it must never become a permanent bonus.
 * When copying a whole campaign, bind private turn anchors to the new identities. */
export function scopedRuleActors(data: EngineState, remapped?: { ids: ReadonlyMap<string, string>; source: EngineState }) {
  return data.actors.map((actor, index) => {
    const rules = actor.data.rulesEngine;
    if (!isRecord(rules) || !Array.isArray(rules.activeEffects) ||
        !rules.activeEffects.some((effect) => isRecord(effect) && effect.kind === "tableModifier")) return actor;
    const expired = new Map<string, string>();
    const activeEffects = rules.activeEffects.flatMap((effect, position) => {
      if (!isRecord(effect) || effect.kind !== "tableModifier") return [effect];
      const expiry = effect.ruleExpiry;
      if (isRecord(expiry)) {
        const combat = data.combats.find((candidate) => candidate.campaignId === actor.campaignId && candidate.id === expiry.combatId &&
          candidate.active && candidate.combatants.some((row) => row.actorId === actor.id));
        if (combat && !expiry.anchor) return [effect];
        if (combat) {
          const original = remapped?.source.actors[index]?.data.rulesEngine;
          const record = isRecord(original) && Array.isArray(original.activeEffects) ? original.activeEffects[position] : effect;
          const tracker = remapped?.source.combats[data.combats.indexOf(combat)] ?? combat;
          const priorId = tracker.combatants.find((row) => row.actorId && ruleDigest([record.id, row.actorId]) === expiry.anchor)?.actorId;
          const actorId = priorId && (remapped?.ids.get(priorId) ?? priorId);
          if (actorId && combat.combatants.some((row) => row.actorId === actorId)) {
            return [{ ...effect, ruleExpiry: { ...expiry, anchor: ruleDigest([effect.id, actorId]) } }];
          }
        }
      }
      if (typeof effect.conditionAt === "string" && Array.isArray(effect.ownedConditionIds)) {
        for (const id of effect.ownedConditionIds) if (typeof id === "string") expired.set(id, effect.conditionAt);
      }
      return [];
    });
    const result = { ...actor.data, rulesEngine: { ...rules, activeEffects } };
    if (expired.size && Array.isArray(actor.data.conditions)) Object.assign(result, {
      conditions: actor.data.conditions.filter((row) => !isRecord(row) || typeof row.id !== "string" ||
        !expired.has(row.id) || expired.get(row.id) !== row.appliedAt || activeEffects.some((effect) =>
          isRecord(effect) && Array.isArray(effect.ownedConditionIds) && effect.ownedConditionIds.includes(row.id))),
    });
    return { ...actor, data: result };
  });
}
