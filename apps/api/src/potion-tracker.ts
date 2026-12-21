import { dnd5ePotionEffect } from "@open-tabletop/api-contracts/dnd-gear";
import { createEvent, type Actor, type Combat } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdActorConditions } from "@open-tabletop/system-sdk";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

/** Match only the marker that syncDnd5eSrdResolvedConditionToCombat wrote
 * for this recipient and combat. A manual or differently timed marker stays. */
function tracker(store: StateStore, actor: Actor, after?: Actor["data"]) {
  const rules = actor.data.rulesEngine;
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID || !isRecord(rules) || !Array.isArray(rules.activeEffects)) return;
  for (const row of rules.activeEffects) {
    if (!isRecord(row) || !Array.isArray(row.ownedConditionIds) || !row.ownedConditionIds.includes("invisible")) continue;
    const drink = dnd5ePotionEffect(row);
    if (drink?.srdPotionId !== "potion-of-invisibility" || !drink.combatId) continue;
    const combat = store.state.combats.find(c => c.active && c.campaignId === actor.campaignId && c.id === drink.combatId);
    const combatant = combat?.combatants.find(target => target.actorId === actor.id);
    const marker = "invisible:" + drink.rounds;
    if (!combat || !combatant?.conditions?.includes(marker)) continue;
    const remaining = after?.rulesEngine;
    if (isRecord(remaining) && Array.isArray(remaining.activeEffects) &&
        remaining.activeEffects.some(effect => isRecord(effect) && effect.id === drink.id)) continue;
    if (after && dnd5eSrdActorConditions({ ...actor, data: after }).some(entry => entry.id === "invisible")) return;
    return { combat, combatant, marker };
  }
}

export function potionTrackerRevision(store: StateStore, actor: Actor, after?: Actor["data"]) {
  return tracker(store, actor, after)?.combat.updatedAt;
}

/** Apply before replacing the sheets and publish once per combat after the shared save. */
export function clearPotionMarkers(
  { store, broadcast }: Pick<CampaignRouteDependencies, "store" | "broadcast">,
  userId: string,
  updates: { actor: Actor; data: Actor["data"] }[],
) {
  const changed = new Set<Combat>();
  for (const { actor, data } of updates) {
    const source = tracker(store, actor, data);
    if (!source) continue;
    const { combat, combatant, marker } = source;
    combatant.conditions = combatant.conditions?.filter(value => value !== marker);
    changed.add(combat);
  }
  for (const combat of changed) combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
  return () => {
    for (const combat of changed) broadcast(createEvent({
      campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat,
    }));
  };
}
