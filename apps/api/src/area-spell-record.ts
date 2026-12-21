import { createEvent, type Actor, type Combat, type DiceRoll } from "@open-tabletop/core";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { rememberRulesMutation } from "./recent-history.js";

/** Apply all changed sheets and the combat tracker once. Every mutation
 * keeps one exact inverse, including concentration and linked conditions. */
export function commitAreaRoots(
  { store, broadcast }: Pick<CampaignRouteDependencies, "store" | "broadcast">, userId: string, { campaignId, id }: { campaignId: string; id: string },
  context: { actors: Map<string, Actor>; combat?: Combat },
  resolution: { actors: Actor[]; combat?: Combat; used: DiceRoll[] },
) {
  const actors = resolution.actors.map(next => {
    const actor = context.actors.get(next.id)!;
    const before = { data: structuredClone(actor.data), revision: actor.updatedAt };
    actor.data = next.data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    return { actorId: actor.id, before, afterRevision: actor.updatedAt };
  });
  const tracker = context.combat;
  const combat = tracker && resolution.combat ? {
    combatId: tracker.id, before: structuredClone(tracker), afterRevision: nextRevisionTimestamp(tracker.updatedAt),
  } : undefined;
  if (combat) Object.assign(tracker!, resolution.combat, { updatedAt: combat.afterRevision });
  const mutation = actors.length || combat ? rememberRulesMutation(store.state, {
    campaignId, kind: "action", committedByUserId: userId, preparedPreviewKey: id,
    roots: { actors, items: [], ...(combat && { combat }) },
  }) : undefined;

  // Like party checks, keep fair rolls private, outside the public dice
  // stream. The adjudicator's audit associates each anonymous die with a job.
  const rolls = resolution.used.map(({ actorId: _, ...row }, index) => ({ ...row, userId, label: "Area spell · roll " + (index + 1) }));
  store.state.rolls.push(...rolls);
  for (const root of actors) broadcastActorUpdated(broadcast, context.actors.get(root.actorId)!);
  if (combat) broadcast(createEvent({ campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: tracker!.id, payload: tracker }));
  return mutation;
}
