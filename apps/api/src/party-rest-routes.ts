import type { PartyRestCommand, StoredPartyRest } from "@open-tabletop/api-contracts";
import { createEvent } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { planPartyRest, RestConflict, validPartyRestCommand } from "./party-rest-plan.js";
import { partyCharacter, partyRestBinding, partyRestSeat } from "./party-rest-scope.js";
import { clearPotionMarkers } from "./potion-tracker.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { dispatchRuleAction } from "./table-rule-actions.js";
import { suspended } from "./table-rules.js";

function invitedOwners(store: StateStore, plan?: StoredPartyRest) {
  const users = new Set<string>();
  if (plan?.phase !== "inviting") return users;
  for (const entry of plan.participants) {
    const actor = partyCharacter(store, plan.campaignId, entry.actorId);
    if (!actor?.ownerUserId) continue;
    const current = partyRestBinding(store, actor);
    if (current.binding === entry.binding && current.owner) users.add(actor.ownerUserId);
  }
  return users;
}

export function registerPartyRestRoutes(app: FastifyInstance, deps: AuthenticatedCampaignRoutes) {
  const { store, requireUser, requireCampaignPermission, broadcast } = deps;
  app.post<{ Params: { campaignId: string }; Body: PartyRestCommand }>("/api/v1/campaigns/:campaignId/party-rest", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const seat = partyRestSeat(store, campaignId, userId);
    const command = request.body;
    if (command?.expectedUserId !== userId) return forbidden(reply, "Reopen the rest under the current account.");
    if (!seat || (!seat.manager && command?.action !== "choose")) return forbidden(reply, "Only a GM can manage a party rest.");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "A party rest requires an Idempotency-Key.");
    if (!command?.expectedUpdatedAt || !validPartyRestCommand(command)) return badRequest(reply, "Choose a valid rest and up to 24 different characters.");
    if (command.action !== "cancel" && suspended(store, campaignId)) return conflict(reply, "Resume play before resting.");

    const previous = store.state.partyRests.find(plan => plan.campaignId === campaignId);
    let prepared;
    try {
      prepared = planPartyRest(store, seat, previous, command);
    } catch (error) {
      if (error instanceof RestConflict) return conflict(reply, error.message);
      throw error;
    }

    const { next, updates = [] } = prepared;
    const audience = command.action === "choose" ? new Set([userId]) : invitedOwners(store, command.action === "invite" ? next : previous);
    // The request's durable mutation gate publishes the whole batch, including
    // any rules, audit entries and idempotency receipt, only after the save.
    store.state.partyRests = store.state.partyRests.filter(plan => plan.campaignId !== campaignId);
    store.state.partyRests.push(next);
    const publishTracker = clearPotionMarkers(deps, userId, updates);
    const changes = updates.map(({ actor, data }) => {
      const before = actor.updatedAt;
      actor.data = data;
      actor.updatedAt = nextRevisionTimestamp(before);
      appendServerAuditLog(store, userId, {
        campaignId, action: "system.actor.rest", targetType: "actor", targetId: actor.id,
        before: { updatedAt: before }, after: { updatedAt: actor.updatedAt, partyRestId: next.id, restType: next.restType },
      });
      return { actor, eventId: actor.updatedAt };
    });
    appendServerAuditLog(store, userId, {
      campaignId, action: "partyRest." + command.action, targetType: "partyRest", targetId: next.id,
      after: { phase: next.phase, updatedAt: next.updatedAt, restType: next.restType },
    });
    const short = next.restType === "short";
    dispatchRuleAction(deps, ...changes.map(({ actor, eventId }) => ({
      campaignId, sourceActorId: actor.id, targetActorIds: [actor.id], eventId,
      event: short ? "shortRest" as const : "longRest" as const, label: short ? "Short rest" : "Long rest",
    })));
    store.save();
    publishTracker();
    for (const { actor } of changes) broadcastActorUpdated(broadcast, actor);
    broadcast(createEvent({ campaignId, type: "partyRest.updated", payload: {} }), {
      refreshFor: viewer => audience.has(viewer) || !!partyRestSeat(store, campaignId, viewer)?.manager,
    });
    return { updated: true };
  });
}
