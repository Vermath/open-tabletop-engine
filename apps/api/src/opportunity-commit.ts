import { createEvent, createTimestamped, type StoredOpportunityAttack } from "@open-tabletop/core";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { CampaignRouteDependencies, MomentRouteDependencies } from "./campaign-route-types.js";
import { actionMoment } from "./map-moments.js";
import type { OpportunityContext } from "./opportunity-context.js";
import type { OpportunityResolution } from "./opportunity-resolution.js";
import { dndRulesMutationUndoDescriptor, rememberRulesMutation } from "./recent-history.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import { withSpentRiders } from "./spell-aftermath.js";
import { dispatchResolvedAction } from "./table-rule-actions.js";

/** All revisions have been rechecked. Reaction, damage and focus cleanup
 * share one exact inverse. Movement stays its own, still uncommitted action. */
export function commitOpportunity(
  runtime: CampaignRouteDependencies & MomentRouteDependencies, userId: string, pending: StoredOpportunityAttack,
  context: OpportunityContext, resolution: OpportunityResolution,
) {
  const { store, broadcast } = runtime;
  const { id, campaignId } = pending;
  const { action, actor: source, dice, result, tracker } = resolution;
  const { option } = context.choices[result.option]!;
  const actors = withSpentRiders(resolution.actors, context.target).map(next => {
    const actor = context.actors.get(next.id)!;
    const before = { data: structuredClone(actor.data), revision: actor.updatedAt };
    actor.data = next.data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    return { actorId: actor.id, before, afterRevision: actor.updatedAt };
  });
  runtime.showMoment(actionMoment(store, {
    campaignId, source, targetActorIds: [context.target.id], resolution: action,
    sourceTokenId: option.tokenId, targetTokenId: context.mover.id,
  }));
  const combat = tracker && {
    combatId: tracker.id, before: structuredClone(context.combat), afterRevision: nextRevisionTimestamp(context.combat.updatedAt),
  };
  if (combat) Object.assign(context.combat, tracker, { updatedAt: combat.afterRevision });
  const mutation = rememberRulesMutation(store.state, {
    campaignId, kind: "action", committedByUserId: userId, preparedPreviewKey: dice[0]!.id,
    roots: { actors, items: [], ...(combat && { combat }) },
  });

  // Keep the fair rolls private and the receipt free of hidden names,
  // token references, inventory, HP and AC. The GM has the detailed review.
  const body = "Opportunity attack · before step " + option.step + " · Reaction spent · " + result.total +
    " (" + result.outcome + ")" + (result.damage === undefined ? "" : " · " + result.damage + " " + option.damageType + " damage");
  const note = createTimestamped("msg", {
    userId, campaignId, type: "whisper" as const, visibility: "whisper" as const, recipientUserIds: [userId], body,
  });
  store.state.rolls.push(...dice);
  store.state.chat.push(note);
  appendServerAuditLog(store, userId, {
    campaignId, action: "system.actor.opportunityAttack", targetType: "actor", targetId: source.id,
    after: {
      id, authorId: pending.authorId, moverTokenId: pending.moverTokenId, option, result,
      rollIds: dice.map(row => row.id), rulesMutationId: mutation.id,
    },
  });
  for (const root of actors) broadcastActorUpdated(broadcast, context.actors.get(root.actorId)!);
  if (combat) broadcast(createEvent({
    campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: context.combat.id, payload: context.combat,
  }));
  broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: note.id, payload: note }));
  dispatchResolvedAction(runtime, { source, eventId: mutation.id, targetActorIds: [context.target.id], resolution: action });
  return dndRulesMutationUndoDescriptor(mutation);
}
