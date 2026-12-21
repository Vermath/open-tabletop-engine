import type { DetectionCommand, StoredDetection } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import type { CreatureSight } from "./creature-sight.js";
import {
  currentDetection, detectionAccess, detectionBinding, detectionObservers, detectionReview, detectionSeat,
  type DetectionVisibility, type ProjectedSight,
} from "./detection.js";
import { rollDetection } from "./detection-skills.js";
import { detectionTurn, spendDetectionAction } from "./detection-turn.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import type { StateStore } from "./store.js";
import { suspended } from "./table-rules.js";

type Params = { campaignId: string; tokenId: string };
type Dependencies = AuthenticatedCampaignRoutes & {
  isTokenVisibleToUser: DetectionVisibility;
  projectedSight: ProjectedSight;
  createCreatureSight(store: StateStore): CreatureSight;
};

function validCommand(value: unknown): value is DetectionCommand {
  if (!isRecord(value) || typeof value.revision !== "string" || !value.revision) return false;
  if (value.action === "setDc") return Object.keys(value).length === 3 && typeof value.dc === "number" &&
    Number.isInteger(value.dc) && value.dc >= 1 && value.dc <= 40;
  if ("spend" in value) return Object.keys(value).length === 3 && (value.action === "hide" || value.action === "search") &&
    (value.spend === "action" || (value.action === "hide" && value.spend === "bonusAction"));
  return Object.keys(value).length === 2 && typeof value.action === "string" &&
    ["hide", "search", "endHide", "endSearch"].includes(value.action);
}

export function detectionReplayAllowed(store: StateStore, request: FastifyRequest, userId: string, visible: DetectionVisibility) {
  if (request.routeOptions.url !== "/api/v1/campaigns/:campaignId/tokens/:tokenId/detection") return true;
  const { campaignId, tokenId } = request.params as Params;
  const seat = detectionSeat(store, campaignId, userId);
  return Boolean(seat && detectionAccess(store, seat, tokenId, visible));
}

export function registerDetectionRoutes(app: FastifyInstance, deps: Dependencies) {
  const { store, requireUser, requireCampaignPermission, broadcast, isTokenVisibleToUser, projectedSight } = deps;
  function resolve(request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId, tokenId } = request.params;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return { response: userId };
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return { response: allowed };
    const seat = detectionSeat(store, campaignId, userId);
    if (!seat) return { response: forbidden(reply, "An active GM or character owner is required.") };
    const access = detectionAccess(store, seat, tokenId, isTokenVisibleToUser);
    if (!access) return { response: notFound(reply, "Choose an available D&D character on this map.") };
    const current = currentDetection(store, access);
    const turn = detectionTurn(store, access);
    return { access, current, turn, review: detectionReview(store, access, current, turn) };
  }

  app.get<{ Params: Params }>("/api/v1/campaigns/:campaignId/tokens/:tokenId/detection", async (request, reply) => {
    const data = resolve(request, reply);
    if ("response" in data) return data.response;
    if (data.access.canJudge) {
      detectionObservers(store, data.access, data.review, projectedSight, deps.createCreatureSight(store));
    }
    return data.review;
  });

  app.post<{ Params: Params; Body: DetectionCommand }>("/api/v1/campaigns/:campaignId/tokens/:tokenId/detection", async (request, reply) => {
    const data = resolve(request, reply);
    if ("response" in data) return data.response;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "A check requires an Idempotency-Key.");
    const command = request.body;
    if (!validCommand(command)) return badRequest(reply, "Choose a check, or use a GM difficulty from 1 to 40.");
    const { access, current, review } = data;
    const { token, scene, campaignId, actor } = access;
    const { action } = command;
    if (!access.canJudge && (action === "setDc" || ((action === "endHide" || action === "hide") && current?.hide && !current.hide.roll))) {
      return forbidden(reply, "Only a GM can set or replace a fixed DC.");
    }
    if ((action === "hide" || action === "search") && !review.canRoll) return forbidden(reply, "Missing permission: dice.roll");
    if (review.revision !== command.revision) return conflict(reply, "The piece or its checks changed. Review the latest values.");
    if (action === "endHide" ? !current?.hide : action === "endSearch" && !current?.search) {
      return conflict(reply, "That check has already ended.");
    }
    if (action !== "endHide" && action !== "endSearch" && suspended(store, campaignId)) return conflict(reply, "Resume the table to check again.");

    const spend = "spend" in command ? command.spend : undefined;
    const cost = spend && data.turn?.[spend];
    if (spend && !cost?.data) return conflict(reply, cost?.blocked ?? "This action is unavailable on the current turn.");
    const record: StoredDetection = current ? { ...current } : createTimestamped("detect", {
      campaignId, tokenId: token.id, actorId: actor.id, sceneId: scene.id, binding: detectionBinding(store, access),
    });
    // A Search later in the same millisecond must still count as newer.
    const last = store.state.detectionChecks.reduce((latest, row) =>
      row.sceneId === scene.id && row.updatedAt > latest ? row.updatedAt : latest, record.updatedAt);
    record.updatedAt = nextRevisionTimestamp(last, token.updatedAt);
    if (action === "endHide") delete record.hide;
    else if (action === "endSearch") delete record.search;
    else if (action === "setDc") record.hide = { checkedAt: record.updatedAt, total: command.dc };
    else {
      try {
        record[action] = { ...rollDetection(action === "hide" ? review.stealth : review.perception, record.updatedAt), ...(spend && { spent: spend }) };
      } catch {
        return conflict(reply, "Review the skill formula and its overrides before rolling again.");
      }
    }

    if (spend && cost?.data) spendDetectionAction(store, access, review.revision, spend, cost.data);
    store.state.detectionChecks = store.state.detectionChecks.filter(row => row.tokenId !== token.id);
    store.state.detectionChecks.push(record);
    store.save();
    const playerCheck = !access.canJudge && (action === "hide" || action === "search");
    broadcast(createEvent({ campaignId, type: "detection.updated", targetId: token.id, actorUserId: access.userId,
      payload: { playerCheck, refreshSheet: Boolean(spend) } }));
    // No private results in replay receipts, public chat, or ordinary roll history.
    return { updated: true };
  });
}
