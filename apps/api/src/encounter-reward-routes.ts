import {
  createEvent, createTimestamped, type CombatReward, type EncounterRewardCommand,
} from "@open-tabletop/core";
import { dnd5eInventoryAssertGraph, dnd5eInventoryItemsForOwner } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { canCampaign } from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import { activeInventoryUser } from "./dnd-inventory.js";
import { planEncounterRewards, rewardedData, type EncounterPlan } from "./encounter-reward-plan.js";
import { newPartyStash, treasureStack } from "./encounter-treasure.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { suspended } from "./table-rules.js";

/** A single reviewed, idempotent settlement per combat. Quick awards remain
 * available for extra objectives. Enemy names only appear in the GM preview. */
export function registerEncounterRewardRoutes(app: FastifyInstance, dependencies: ContentRouteDependencies) {
  const { store, broadcast } = dependencies;
  app.post<{ Params: { combatId: string }; Body: EncounterRewardCommand }>("/api/v1/combats/:combatId/dnd/settlement", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const combat = store.state.combats.find((row) => row.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const { campaignId } = combat;
    const campaign = store.state.campaigns.find((row) => row.id === campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const userId = activeInventoryUser(dependencies, reply, request.headers, campaignId);
    if (typeof userId !== "string") return userId;
    const input = request.body;
    const seat = store.state.members.find((row) => row.userId === userId && row.campaignId === campaignId);
    const permissions = ["combat.manage", "campaign.update", "actor.read", "actor.readPrivate", "actor.update", "token.reveal"] as const;
    if (userId !== input.expectedUserId || !seat || !["gm", "owner", "assistant_gm"].includes(seat.role) ||
        !permissions.every((permission) => canCampaign(store, userId, campaignId, permission))) {
      return forbidden(reply, "Only a GM with combat and private character access can distribute encounter rewards.");
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Include an Idempotency-Key.");
    const revision = requireExpectedRevision(reply, {
      resourceType: "combat", resourceId: combat.id, currentUpdatedAt: combat.updatedAt,
      expectedUpdatedAt: input.expectedUpdatedAt, current: { id: combat.id, updatedAt: combat.updatedAt }, label: "Combat",
    });
    if (revision !== true) return revision;
    if (combat.rewards?.some((reward) => reward.settlement)) return conflict(reply, "This encounter has already been distributed.");
    let plan: EncounterPlan;
    try {
      plan = planEncounterRewards(store, combat, userId, input.split);
    } catch (error) {
      return badRequest(reply, error instanceof Error ? error.message : "Check the party and their inventory.");
    }
    const { preview, recipients } = plan;
    if (input.action === "preview") return preview;
    if (input.action !== "distribute" || input.previewKey !== preview.previewKey) return conflict(reply, "The encounter or party changed. Review again.");
    if (preview.blockers.length) return conflict(reply, preview.blockers[0]!);
    if (suspended(store, campaignId)) return conflict(reply, "Resume play before awarding rewards.");
    const stash = preview.newStash ? newPartyStash(campaignId) : plan.stash;
    const revisions = [combat.updatedAt, campaign.updatedAt, ...recipients.map((actor) => actor.updatedAt)];
    if (stash) revisions.push(stash.updatedAt);
    const at = nextRevisionTimestamp(revisions.sort().at(-1)!);
    const { totalXp, totalGp, xpPerActor, gpPerActor, unallocatedXp, unallocatedGp } = preview;
    const note = input.split.note?.trim();
    const reward: CombatReward = createTimestamped("rwrd", {
      combatId: combat.id, campaignId, settlement: true, awardedByUserId: userId, recipientActorIds: recipients.map((actor) => actor.id),
      totalXp, totalGp, xpPerActor, gpPerActor, unallocatedXp, unallocatedGp,
      loot: preview.items.map((item) => item.name), ...(note && { note }),
    });
    const items = preview.items.map((item) => treasureStack(reward, { ...item, type: "gear", data: {} },
      item.recipientActorId ? { actorId: item.recipientActorId } : { stashId: stash!.id }, at));
    if (items.length) {
      reward.lootItemIds = items.map((item) => item.id);
      const updated = [...store.state.items, ...items];
      try {
        for (const actorId of new Set(items.map((item) => item.actorId))) {
          const owner = actorId ? { kind: "actor" as const, actorId } : { kind: "party_stash" as const, stashId: stash!.id };
          dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner(updated, owner));
        }
      } catch { return conflict(reply, "Review the destination inventories before giving treasure."); }
    }
    const updates = recipients.filter((actor) => xpPerActor || gpPerActor || items.some((item) => item.actorId === actor.id))
      .map((actor) => ({ actor, data: rewardedData(actor, xpPerActor, gpPerActor) }));
    for (const { actor, data } of updates) Object.assign(actor, { data, updatedAt: at });
    if (stash) {
      stash.updatedAt = at;
      if (preview.newStash) { campaign.updatedAt = at; store.state.items.push(stash); }
    }
    store.state.items.push(...items);
    combat.rewards = [...(combat.rewards ?? []), reward];
    combat.updatedAt = at;
    appendServerAuditLog(store, userId, { campaignId, action: "combat.rewardsDistributed", targetType: "combat",
      targetId: combat.id, after: { reward, ...(stash && { stashId: stash.id }) } });
    store.save();
    for (const { actor } of updates) broadcastActorUpdated(broadcast, actor);
    for (const item of stash ? [stash, ...items] : items) broadcast(createEvent({ campaignId, actorUserId: userId,
      type: item === stash && !preview.newStash ? "item.updated" : "item.created", targetId: item.id, payload: item }));
    broadcast(createEvent({ campaignId, actorUserId: userId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
    return { ...preview, status: "distributed", rewardId: reward.id };
  });
}
