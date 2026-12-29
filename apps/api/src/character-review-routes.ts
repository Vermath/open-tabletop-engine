import { findSystemActor } from "./system-actor-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { actorItems, canReadActorPrivateData, canUpdateActorForUser, actorPayloadForUser } from "./campaign-record-access.js";
import { opaqueHeaderText, isStringRecord } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { staleWriteConflict, ownedItemRevisionMismatch } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createId,
  nowIso,
  type DndCharacterReviewDecisionRequest,
  type DndCharacterReviewEntry,
  type DndCharacterReviewListResponse,
  type DndCharacterReviewPolicyUpdateRequest,
  type DndCharacterReviewState,
  type DndCharacterReviewSubmitRequest,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  DND_CHARACTER_REVIEW_DATA_KEY,
  dndCharacterReviewEntry,
  dndCharacterReviewPolicy,
  readDndCharacterReview,
} from "./dnd-character-review.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import { groupBy } from "./collection-counts.js";
import { validPlayerCreationPolicy } from "./player-character-creation.js";
import { activeCampaignSeat } from "./campaign-seat.js";

type ReviewRoutes = Omit<ContentRouteDependencies, "currentUserId">;

const reviewActions = {
  submitted: "actor.characterReviewSubmitted",
  approved: "actor.characterReviewApproved",
  changes_requested: "actor.characterReviewChangesRequested",
};

// Review metadata is excluded from the build fingerprint. Use the exact assessment
// we authorized for the stored review, the audit summary and the response.
function saveReview(
  { store, broadcast }: ReviewRoutes,
  userId: string,
  entry: DndCharacterReviewEntry,
  review: DndCharacterReviewState,
): DndCharacterReviewEntry {
  const { actor, review: previous } = entry;
  const { status, fingerprint, decision, validation } = review;
  actor.data = { ...structuredClone(actor.data), [DND_CHARACTER_REVIEW_DATA_KEY]: review };
  actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
  appendServerAuditLog(store, userId, {
    campaignId: actor.campaignId,
    action: reviewActions[status],
    targetType: "actor",
    targetId: actor.id,
    before: previous ? { status: previous.status, fingerprint: previous.fingerprint } : { status: "not_submitted" },
    after: {
      status,
      fingerprint,
      ...(decision ? { overrideValidation: decision.overrideValidation, reason: decision.reason } : {}),
      errors: validation.errors,
      warnings: validation.warnings,
    },
  });
  store.save();
  broadcastActorUpdated(broadcast, actor);
  return {
    ...entry,
    actor: actorPayloadForUser(store, userId, actor),
    review,
    stale: false,
    effectiveStatus: status,
    expectedActorUpdatedAt: actor.updatedAt,
  };
}

export function registerCharacterReviewRoutes(app: FastifyInstance, dependencies: ReviewRoutes) {
  const { store, broadcast, requireCampaignPermission, requireUser, requireCampaignActiveOrganization } = dependencies;

  app.get<{ Params: { campaignId: string } }>(
    "/api/v1/campaigns/:campaignId/dnd/character-reviews",
    async (request, reply): Promise<DndCharacterReviewListResponse | FastifyReply> => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const byActor = groupBy(
        store.state.items.filter((item) => item.campaignId === campaign.id && item.actorId),
        (item) => item.actorId,
      );
      return {
        policy: dndCharacterReviewPolicy(campaign),
        campaignUpdatedAt: campaign.updatedAt,
        entries: store.state.actors
          .filter(
            (actor) => actor.campaignId === campaign.id && actor.systemId === DND_5E_SRD_SYSTEM_ID && actor.type.toLowerCase() === "character",
          )
          .filter((actor) => canReadActorPrivateData(store, userId, campaign.id, actor))
          .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
          .map((actor) => dndCharacterReviewEntry(actor, byActor.get(actor.id) ?? [])),
      };
    },
  );

  app.patch<{ Params: { campaignId: string }; Body: DndCharacterReviewPolicyUpdateRequest }>(
    "/api/v1/campaigns/:campaignId/dnd/character-review-policy",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Character review policy changes require an Idempotency-Key header");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      if (request.body?.mode !== "optional" && request.body?.mode !== "required")
        return badRequest(reply, "Character review policy mode must be optional or required");
      if (typeof request.body.expectedCampaignUpdatedAt !== "string" || !request.body.expectedCampaignUpdatedAt.trim())
        return badRequest(reply, "expectedCampaignUpdatedAt is required");
      if (request.body.expectedCampaignUpdatedAt !== campaign.updatedAt)
        return staleWriteConflict(reply, {
          resourceType: "campaign",
          resourceId: campaign.id,
          expectedUpdatedAt: request.body.expectedCampaignUpdatedAt,
          currentUpdatedAt: campaign.updatedAt,
          current: campaign,
        });
      const requested = request.body.playerCreation;
      if (requested !== undefined && requested !== null) {
        if (request.body.mode !== "optional" || campaign.defaultSystemId !== DND_5E_SRD_SYSTEM_ID || !validPlayerCreationPolicy(requested)) {
          return badRequest(reply, "Direct player creation needs optional review, D&D SRD, a starting level from 1 to 20 and a starting position setting.");
        }
        const seat = activeCampaignSeat(store.state, campaign.id, userId);
        if (!seat || !["owner", "gm"].includes(seat.member.role)) return forbidden(reply, "Only a campaign owner or GM can enable player creation.");
      }
      const playerCreation = request.body.mode === "optional"
        ? requested === undefined ? campaign.characterReviewPolicy?.playerCreation : requested
        : undefined;
      const before = campaign.characterReviewPolicy ? structuredClone(campaign.characterReviewPolicy) : { mode: "optional", configured: false };
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      campaign.characterReviewPolicy = {
        mode: request.body.mode, updatedAt: campaign.updatedAt, updatedByUserId: userId,
        ...(playerCreation && { playerCreation: { ...playerCreation } }),
      };
      appendServerAuditLog(store, userId, {
        campaignId: campaign.id,
        action: "campaign.characterReviewPolicyUpdated",
        targetType: "campaign",
        targetId: campaign.id,
        before,
        after: campaign.characterReviewPolicy,
      });
      store.save();
      broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
      return { policy: dndCharacterReviewPolicy(campaign), campaignUpdatedAt: campaign.updatedAt };
    },
  );

  app.post<{ Params: { campaignId: string; actorId: string }; Body: DndCharacterReviewSubmitRequest }>(
    "/api/v1/campaigns/:campaignId/dnd/character-reviews/:actorId/submit",
    async (request, reply) => {
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Character review submission requires an Idempotency-Key header");
      const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
      if (activeOrganization !== true) return activeOrganization;
      const actor = findSystemActor(store, request.params.campaignId, DND_5E_SRD_SYSTEM_ID, request.params.actorId);
      if (!actor || actor.type.toLowerCase() !== "character") return notFound(reply, "D&D character not found");
      if (!canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Only the character owner or an actor editor can submit this character");
      if (typeof request.body?.expectedActorUpdatedAt !== "string" || !isStringRecord(request.body?.expectedItemUpdatedAt))
        return badRequest(reply, "Character and item revisions are required");
      if (request.body.expectedActorUpdatedAt !== actor.updatedAt)
        return staleWriteConflict(reply, {
          resourceType: "actor",
          resourceId: actor.id,
          expectedUpdatedAt: request.body.expectedActorUpdatedAt,
          currentUpdatedAt: actor.updatedAt,
          current: actorPayloadForUser(store, userId, actor),
        });
      const items = actorItems(store, actor);
      const itemMismatch = ownedItemRevisionMismatch(items, request.body.expectedItemUpdatedAt);
      if (itemMismatch)
        return reply
          .code(409)
          .send({
            error: "conflict",
            code: "stale_write",
            message: `${itemMismatch.name} changed before review submission. Reload and submit again.`,
            resourceType: "item",
            resourceId: itemMismatch.id,
            expectedUpdatedAt: request.body.expectedItemUpdatedAt[itemMismatch.id],
            currentUpdatedAt: itemMismatch.updatedAt,
          });
      const entry = dndCharacterReviewEntry(actor, items);
      return saveReview(dependencies, userId, entry, {
        version: 1,
        id: entry.review?.id ?? createId("crv"),
        status: "submitted",
        fingerprint: entry.currentFingerprint,
        submittedAt: nowIso(),
        submittedByUserId: userId,
        validation: entry.currentValidation,
      });
    },
  );

  app.post<{ Params: { campaignId: string; actorId: string }; Body: DndCharacterReviewDecisionRequest }>(
    "/api/v1/campaigns/:campaignId/dnd/character-reviews/:actorId/decision",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Character review decisions require an Idempotency-Key header");
      const actor = findSystemActor(store, request.params.campaignId, DND_5E_SRD_SYSTEM_ID, request.params.actorId);
      if (!actor || actor.type.toLowerCase() !== "character") return notFound(reply, "D&D character not found");
      const body = request.body ?? ({} as DndCharacterReviewDecisionRequest);
      if (body.action !== "approve" && body.action !== "request_changes")
        return badRequest(reply, "Decision action must be approve or request_changes");
      if (typeof body.expectedActorUpdatedAt !== "string" || typeof body.expectedFingerprint !== "string")
        return badRequest(reply, "Decision actor revision and submitted fingerprint are required");
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (body.reason !== undefined && typeof body.reason !== "string") return badRequest(reply, "Decision reason must be a string");
      if (reason.length > 1000) return badRequest(reply, "Decision reason must be 1000 characters or fewer");
      const overrideValidation = body.action === "approve" && body.overrideValidation === true;
      if (body.action === "request_changes" && !reason) return badRequest(reply, "A reason is required when requesting changes");
      if (overrideValidation && !reason) return badRequest(reply, "A reason is required when overriding validation errors");
      if (body.expectedActorUpdatedAt !== actor.updatedAt)
        return staleWriteConflict(reply, {
          resourceType: "actor",
          resourceId: actor.id,
          expectedUpdatedAt: body.expectedActorUpdatedAt,
          currentUpdatedAt: actor.updatedAt,
          current: actorPayloadForUser(store, userId, actor),
        });
      const review = readDndCharacterReview(actor);
      if (!review || review.status !== "submitted") return conflict(reply, "Character must have a current submitted review");
      const entry = dndCharacterReviewEntry(actor, actorItems(store, actor));
      const fingerprint = entry.currentFingerprint;
      if (body.expectedFingerprint !== review.fingerprint || fingerprint !== review.fingerprint)
        return reply
          .code(409)
          .send({
            error: "conflict",
            code: "stale_character_review",
            message: "The character changed after submission. Ask the owner to review and submit again.",
            expectedFingerprint: body.expectedFingerprint,
            submittedFingerprint: review.fingerprint,
            currentFingerprint: fingerprint,
          });
      const validation = entry.currentValidation;
      if (body.action === "approve" && validation.errors > 0 && !overrideValidation)
        return conflict(reply, "Validation errors block approval unless the DM records an override reason");
      const status = body.action === "approve" ? "approved" : "changes_requested";
      return saveReview(dependencies, userId, entry, {
        ...review,
        status,
        validation,
        decision: { status, decidedAt: nowIso(), decidedByUserId: userId, ...(reason ? { reason } : {}), overrideValidation },
      });
    },
  );
}
