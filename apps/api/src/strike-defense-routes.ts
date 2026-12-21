import type { StrikeDefenseInput } from "@open-tabletop/api-contracts";
import { createEvent, type Combat, type CombatAction } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { rulesReviewSeat } from "./rules-review-seat.js";
import { appendServerAuditLog } from "./server-audit.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { canAnswerDefense, defenseParticipantsCurrent, stageStrikeDefense } from "./strike-defense.js";
import { suspended } from "./table-rules.js";
import type { SightForRequest } from "./weapon-targeting.js";

interface Dependencies extends AuthenticatedCampaignRoutes {
  combatPayloadForUser(store: StateStore, userId: string, combat: Combat): Combat;
  combatActionPayloadForUser(store: StateStore, userId: string, campaignId: string, action: CombatAction): CombatAction;
  sightForRequest: SightForRequest;
}

function validDefense(value: unknown): value is StrikeDefenseInput {
  if (!isRecord(value) || Object.keys(value).some(key => !["expectedUpdatedAt", "expectedUserId", "choice", "slot"].includes(key)) ||
      typeof value.expectedUpdatedAt !== "string" || !value.expectedUpdatedAt.trim() || typeof value.expectedUserId !== "string") return false;
  if (value.choice === "shield") return value.slot === "pact" || value.slot === "feature" ||
    (typeof value.slot === "number" && Number.isInteger(value.slot) && value.slot >= 1 && value.slot <= 9);
  return value.slot === undefined && (value.choice === "pass" || value.choice === "dodge" || value.choice === "deflect");
}

export function registerStrikeDefenseRoutes(app: FastifyInstance, deps: Dependencies) {
  const { store, requireUser, requireCampaignPermission, broadcast, combatPayloadForUser, combatActionPayloadForUser } = deps;
  app.post<{ Params: { combatId: string; actionId: string }; Body: StrikeDefenseInput }>("/api/v1/combats/:combatId/actions/:actionId/defense", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const combat = store.state.combats.find(row => row.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const { campaignId } = combat;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "dice.roll");
    if (allowed !== true) return allowed;
    const seat = rulesReviewSeat(store, campaignId, userId);
    if (!seat || request.body?.expectedUserId !== userId) return forbidden(reply, "Reopen this reaction under the current account.");
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key || !validDefense(request.body)) return badRequest(reply, "Choose a defense and send an Idempotency-Key and combat revision.");
    const action = combat.actions?.find(row => row.id === request.params.actionId);
    if (!action || action.status !== "pending_gm" || !action.defense || !combat.active) return conflict(reply, "This hit is not awaiting a defense.");
    if (!canAnswerDefense(store, userId, action)) return forbidden(reply, "Only the defender or a GM can decide this reaction.");
    if (!defenseParticipantsCurrent(store, action)) return conflict(reply, "The defender or attacker changed. Review the strike again.");
    const project = (row: CombatAction) => ({
      combat: combatPayloadForUser(store, userId, combat),
      combatAction: combatActionPayloadForUser(store, userId, campaignId, row),
    });
    // Store only a digest on the action. Every retry is projected through
    // today's membership and sheet permissions, never a cached private reply.
    const digest = hashStableJson([seat.id, seat.updatedAt, userId, action.id, key, request.body]);
    if (action.defense.choice) {
      const resolution = action.resolution;
      if (isRecord(resolution) && isRecord(resolution.action) && isRecord(resolution.action.metadata) &&
          resolution.action.metadata.defenseReceipt === digest) return project(action);
      return conflict(reply, "The defender already answered.");
    }
    if (suspended(store, campaignId)) return conflict(reply, "Resume play before choosing a defense.");
    if (combat.updatedAt !== request.body.expectedUpdatedAt || action.expectedCombatUpdatedAt !== combat.updatedAt) {
      return conflict(reply, "Combat changed. Review this attack again.");
    }
    const now = nextRevisionTimestamp(combat.updatedAt);
    const result = stageStrikeDefense(store, combat, action, request.body, now, deps.sightForRequest);
    if ("error" in result) return conflict(reply, result.error);
    const next = result.action;
    const resolution = next.resolution;
    if (!isRecord(resolution) || !isRecord(resolution.action) || !isRecord(resolution.action.metadata)) return conflict(reply, "Review the attack again.");
    resolution.action.metadata.defenseReceipt = digest;
    combat.updatedAt = next.updatedAt = next.expectedCombatUpdatedAt = now;
    combat.actions = combat.actions!.map(row => row.id === action.id ? next : row);
    appendServerAuditLog(store, userId, { campaignId, action: "combat.defenseAnswered", targetType: "combat", targetId: combat.id, after: { actionId: action.id } });
    store.save();
    broadcast(createEvent({ campaignId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
    return project(next);
  });
}
