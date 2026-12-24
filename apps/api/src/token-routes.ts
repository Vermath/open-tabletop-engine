/** Token placement, movement, targeting and removal. */
import {
  createEvent, createTimestamped, type EngineEvent, isTokenLamp, nowIso, type PermissionName, type Token, type TokenFace,
  type TokenMoveBatchRequest,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { validTokenArt } from "./asset-records.js";
import { isTokenOwnedByUser } from "./board-seat.js";
import { actorItems, campaignIdForScene, campaignMemberUserIds, canReadSceneRecord } from "./campaign-record-access.js";
import { campaignIdForToken, sendTokenMoveBatchCommandFailure } from "./campaign-records.js";
import { dndCharacterApprovalConflict } from "./combat-rules.js";
import { observeZoneMoves } from "./combat-zone-observation.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { currentUserId, requireCampaignPermission, requireUser } from "./request-access.js";
import type { EngineEventDispatchOptions } from "./request-durability.js";
import { movementContextForUser } from "./movement-context.js";
import {
  normalizeTokenLayerPatch, normalizeTokenMovePatch, normalizeTokenTabletopPatch, normalizeTokenTransformPatch,
  normalizeTokenVisionPatch, rejectTokenTabletopPatch, tokenLayer, tokenMoveOnlyPatch, type TokenPatchBody, tokenPatchFromBody,
} from "./request-patches.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { detachMapReferences } from "./scene-level-mutations.js";
import {
  canMoveToken, canReadHiddenTokens, isTokenVisibleToUser, rememberSceneSight, visibleTokensForUser,
} from "./scene-sight.js";
import { exceedsSceneVisionBudget, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { applyTokenFaceChange, canManageTokenFaces, storeTokenFaces, validTokenFaces } from "./token-faces.js";
import { canEditLamp, canUseLamp, isLampPatch, lampPatch } from "./token-lamp.js";
import { commitPreparedTokenMoveBatchCommand, prepareTokenMoveBatchCommand, turnMovementPatch } from "./token-move-command.js";

export interface TokenRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

export function registerTokenRoutes(
  app: FastifyInstance,
  { store, broadcast }: TokenRouteDependencies,
): void {
  app.get<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/tokens", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    return visibleTokensForUser(store, userId, campaignId, { sceneId: scene.id });
  });

  app.post<{ Params: { sceneId: string }; Body: Partial<Token> & { tokenFaces?: TokenFace[] } }>("/api/v1/scenes/:sceneId/tokens", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.create");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    if (scene.levels && !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const campaign = store.state.campaigns.find((item) => item.id === campaignId)!;
    const linkedActor = typeof request.body.actorId === "string" ? store.state.actors.find((actor) => actor.id === request.body.actorId && actor.campaignId === campaignId) : undefined;
    if (linkedActor && !dndCharacterIsApproved(campaign, linkedActor, actorItems(store, linkedActor))) {
      return reply.code(409).send({ error: "conflict", code: "character_approval_required", message: `${linkedActor.name} must have a current DM approval before a token can be placed while character approval is required.`, actorId: linkedActor.id });
    }
    const normalizedTransform = normalizeTokenTransformPatch(request.body);
    if ("error" in normalizedTransform) return badRequest(reply, normalizedTransform.error);
    const normalizedLayer = normalizeTokenLayerPatch(request.body);
    if ("error" in normalizedLayer) return badRequest(reply, normalizedLayer.error);
    const defaultOwnerUserIds = request.body.ownerUserIds === undefined && !canReadHiddenTokens(store, userId, campaignId) ? [userId] : [];
    const { tokenFaces } = request.body;
    if (tokenFaces !== undefined) {
      if (!canManageTokenFaces(store, userId, campaignId)) return forbidden(reply, "Only a GM can add private token faces.");
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Creating token faces requires an Idempotency-Key header");
      if (!validTokenFaces(store.state, campaignId, tokenFaces)) return badRequest(reply, "Choose 2–12 different active campaign images with short labels.");
    }
    if (!validTokenArt(store, userId, campaignId, request.body.imageAssetId)) return badRequest(reply, "Choose an image for token art");
    const requestedTokenId = typeof request.body.id === "string" ? request.body.id.trim() : "";
    if (request.body.visionCone === null) return badRequest(reply, "Omit the vision cone to create a token with full-circle sight.");
    if (request.body.lamp !== undefined) {
      if (!canEditLamp(store, userId, campaignId)) return forbidden(reply, "Only scene and token editors can attach a light.");
      if (!isTokenLamp(request.body.lamp)) return badRequest(reply, "Check the carried light's settings.");
    }
    if (requestedTokenId && !/^tok_[A-Za-z0-9_-]+$/.test(requestedTokenId)) return badRequest(reply, "token id must start with tok_ and contain only letters, numbers, underscore, or hyphen");
    if (requestedTokenId && store.state.tokens.some((item) => item.id === requestedTokenId)) return conflict(reply, "Token id already exists");
    const token = createTimestamped("tok", {
      ...(requestedTokenId ? { id: requestedTokenId } : {}),
      sceneId: scene.id,
      actorId: request.body.actorId,
      name: request.body.name ?? "New Token",
      x: request.body.x ?? 100,
      y: request.body.y ?? 100,
      width: request.body.width ?? scene.gridSize,
      height: request.body.height ?? scene.gridSize,
      rotation: normalizedTransform.patch.rotation ?? 0,
      elevation: normalizedTransform.patch.elevation ?? 0,
      layer: normalizedLayer.patch.layer ?? "player",
      hidden: Boolean(request.body.hidden),
      locked: Boolean(request.body.locked),
      visionEnabled: request.body.visionEnabled ?? true,
      visionRadius: request.body.visionRadius ?? 160,
      brightVisionRadius: request.body.brightVisionRadius,
      dimVisionRadius: request.body.dimVisionRadius,
      senses: request.body.senses,
      ...(request.body.visionCone !== undefined ? { visionCone: request.body.visionCone } : {}),
      ...(request.body.lamp ? { lamp: { ...request.body.lamp } } : {}),
      disposition: request.body.disposition ?? "neutral",
      // A character already has a face. Their token should show it.
      imageAssetId: request.body.imageAssetId ?? (validTokenArt(store, userId, campaignId, linkedActor?.imageAssetId) ? linkedActor?.imageAssetId : undefined),
      ownerUserIds: defaultOwnerUserIds,
      notes: "",
      conditions: [],
      auras: [],
      targetedByUserIds: [],
      metadata: request.body.metadata ?? {},
    }) satisfies Token;
    const normalizedVision = normalizeTokenVisionPatch(token, {});
    if ("error" in normalizedVision) return badRequest(reply, normalizedVision.error);
    const normalizedTabletop = normalizeTokenTabletopPatch(request.body, campaignMemberUserIds(store, campaignId));
    if ("error" in normalizedTabletop) return rejectTokenTabletopPatch(reply, normalizedTabletop);
    Object.assign(token, normalizedVision.patch, normalizedLayer.patch, normalizedTabletop.patch);
    if ((token.visionEnabled || token.lamp?.lit) && exceedsSceneVisionBudget(scene.walls, scene.lights, store.state.tokens, scene.id, [token])) throw new SceneVisionBudgetError();
    store.state.tokens.push(token);
    if (tokenFaces) storeTokenFaces(store.state, campaignId, token, tokenFaces);
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "token.created", targetId: token.id, payload: tokenFaces ? { ...token, refreshRequired: true } : token }));
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return token;
  });

  app.post<{ Params: { sceneId: string }; Body: TokenMoveBatchRequest }>("/api/v1/scenes/:sceneId/tokens/move", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.move");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) {
      return badRequest(reply, "Atomic token movement requires an Idempotency-Key header");
    }

    const prepared = prepareTokenMoveBatchCommand({
      scene,
      tokens: store.state.tokens,
      request: request.body,
      canReadToken: (token) => isTokenVisibleToUser(store, userId, campaignId, token),
      canMoveToken: (token) => canMoveToken(store, userId, campaignId, token),
      movementContext: () => movementContextForUser(store, userId, scene),
    });
    if (!prepared.ok) return sendTokenMoveBatchCommandFailure(reply, prepared.error);

    const movedTokens = prepared.value.changes.map(({ token, x, y }) => ({ ...token, x, y }));
    if (exceedsSceneVisionBudget(scene.walls, scene.lights, store.state.tokens, scene.id, movedTokens)) throw new SceneVisionBudgetError();
    const committed = commitPreparedTokenMoveBatchCommand(prepared.value, (floor, travellers, checked) => rememberSceneSight(store, floor, travellers, checked), store.state.combats);
    observeZoneMoves(store, scene, prepared.value);
    appendServerAuditLog(store, userId, {
      campaignId,
      action: "token.move.batch",
      targetType: "scene",
      targetId: scene.id,
      before: { tokens: prepared.value.beforePositions },
      after: {
        movedAt: committed.result.movedAt,
        ...(prepared.value.checkedPlan ? { movementPlan: prepared.value.checkedPlan } : {}),
        tokens: committed.result.tokens.map((token) => ({ tokenId: token.id, x: token.x, y: token.y, updatedAt: token.updatedAt })),
      },
    });
    store.save();
    broadcast(createEvent({ campaignId, type: "token.moved.batch", actorUserId: userId, targetId: scene.id, payload: committed.eventPayload }));
    return committed.result;
  });

  app.post<{ Params: { tokenId: string }; Body: { targeted?: boolean } }>("/api/v1/tokens/:tokenId/target", async (request, reply) => {
    const campaignId = campaignIdForToken(store, request.params.tokenId);
    if (!campaignId) return notFound(reply, "Token not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.read");
    if (allowed !== true) return allowed;
    const token = store.state.tokens.find((item) => item.id === request.params.tokenId);
    if (!token) return notFound(reply, "Token not found");
    const userId = currentUserId(store, request.headers)!;
    const scene = store.state.scenes.find((item) => item.id === token.sceneId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Token not found");
    if (!isTokenVisibleToUser(store, userId, campaignId, token)) return notFound(reply, "Token not found");
    if (!canReadHiddenTokens(store, userId, campaignId) && tokenLayer(token) !== "player") return forbidden(reply, "Only player layer tokens can be targeted");
    if (typeof request.body.targeted !== "boolean") return badRequest(reply, "targeted must be a boolean");
    const targetedByUserIds = new Set(token.targetedByUserIds ?? []);
    if (request.body.targeted) targetedByUserIds.add(userId);
    else targetedByUserIds.delete(userId);
    token.targetedByUserIds = [...targetedByUserIds].sort();
    token.updatedAt = nowIso();
    store.save();
    if (scene) {
      broadcast(createEvent({ campaignId: scene.campaignId, type: "token.updated", targetId: token.id, payload: token }));
    }
    return token;
  });

  app.patch<{ Params: { tokenId: string }; Body: TokenPatchBody }>("/api/v1/tokens/:tokenId", async (request, reply) => {
    const campaignId = campaignIdForToken(store, request.params.tokenId);
    if (!campaignId) return notFound(reply, "Token not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const token = store.state.tokens.find((item) => item.id === request.params.tokenId);
    if (!token) return notFound(reply, "Token not found");
    const readableScene = store.state.scenes.find((item) => item.id === token.sceneId);
    if (!readableScene || !canReadSceneRecord(store, userId, readableScene)) return notFound(reply, "Token not found");
    if (!isTokenVisibleToUser(store, userId, campaignId, token)) return notFound(reply, "Token not found");
    if (request.body.faceChange !== undefined) {
      const permitted = requireCampaignPermission(store, reply, request.headers, campaignId, "token.update");
      if (permitted !== true) return permitted;
      if (!canManageTokenFaces(store, userId, campaignId)) return forbidden(reply, "Only a GM can change token faces.");
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Changing token faces requires an Idempotency-Key header");
      if (Object.keys(request.body).some((key) => key !== "faceChange" && key !== "expectedUpdatedAt")) {
        return badRequest(reply, "Change the token face separately from other edits.");
      }
      const revision = requireExpectedRevision(reply, { resourceType: "token", resourceId: token.id, current: token,
        currentUpdatedAt: token.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, label: "Token face" });
      if (revision !== true) return revision;
      const error = applyTokenFaceChange(store, userId, campaignId, token, request.body.faceChange);
      if (error) return badRequest(reply, error);
      store.save();
      broadcast(createEvent({ campaignId, type: "token.updated", actorUserId: userId, targetId: token.id, payload: { ...token, refreshRequired: true } }));
      return token;
    }
    if (isLampPatch(request.body)) {
      const permitted = requireCampaignPermission(store, reply, request.headers, campaignId,
        canEditLamp(store, userId, campaignId) ? "token.update" : "token.move");
      if (permitted !== true) return permitted;
      if (!canUseLamp(store, userId, campaignId, token, request.body, isTokenOwnedByUser(store, userId, token))) {
        return forbidden(reply, "You cannot change this token's light.");
      }
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "A carried light change requires an Idempotency-Key header");
      const revision = requireExpectedRevision(reply, { resourceType: "token", resourceId: token.id, current: token,
        currentUpdatedAt: token.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, label: "Token light" });
      if (revision !== true) return revision;
      const next = lampPatch(token, request.body);
      if ("error" in next) return badRequest(reply, next.error);
      if (next.lamp?.lit && exceedsSceneVisionBudget(readableScene.walls, readableScene.lights, store.state.tokens, readableScene.id, [{ ...token, ...next }])) {
        throw new SceneVisionBudgetError();
      }
      const before = { lamp: token.lamp ?? null };
      if (next.lamp) token.lamp = next.lamp;
      else delete token.lamp;
      token.updatedAt = nextRevisionTimestamp(token.updatedAt);
      appendServerAuditLog(store, userId, { campaignId, action: "token.lamp", targetType: "token", targetId: token.id,
        before, after: { lamp: token.lamp ?? null } });
      store.save();
      broadcast(createEvent({ campaignId, type: "token.updated", actorUserId: userId, targetId: token.id, payload: token }));
      return token;
    }
    const moved = request.body.x !== undefined || request.body.y !== undefined;
    const moveOnly = moved && tokenMoveOnlyPatch(request.body);
    const permission: PermissionName = moveOnly ? "token.move" : "token.update";
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
    if (allowed !== true) return allowed;
    if (moved && !canMoveToken(store, userId, campaignId, token)) return forbidden(reply, token.locked ? "Token is locked by the GM" : "Missing token ownership");
    if (!validTokenArt(store, userId, campaignId, request.body.imageAssetId ?? undefined)) return badRequest(reply, "Choose an image for token art");
    if (request.body.actorId != null) {
      const linkedActor = store.state.actors.find((actor) => actor.id === request.body.actorId && actor.campaignId === campaignId);
      if (!linkedActor) return badRequest(reply, "Choose an actor in this campaign");
      if (linkedActor.id !== token.actorId) {
        const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId)!;
        const approvalConflict = dndCharacterApprovalConflict(campaign, linkedActor, actorItems(store, linkedActor), "linked to a token");
        if (approvalConflict) return reply.code(409).send(approvalConflict);
      }
    }
    const scene = readableScene;
    const normalizedVision = normalizeTokenVisionPatch(request.body, token);
    if ("error" in normalizedVision) return badRequest(reply, normalizedVision.error);
    const normalizedTabletop = normalizeTokenTabletopPatch(request.body, campaignMemberUserIds(store, campaignId));
    if ("error" in normalizedTabletop) return rejectTokenTabletopPatch(reply, normalizedTabletop);
    const normalizedLayer = normalizeTokenLayerPatch(request.body);
    if ("error" in normalizedLayer) return badRequest(reply, normalizedLayer.error);
    const normalizedMove = normalizeTokenMovePatch(request.body);
    if ("error" in normalizedMove) return badRequest(reply, normalizedMove.error);
    const normalizedTransform = normalizeTokenTransformPatch(request.body);
    if ("error" in normalizedTransform) return badRequest(reply, normalizedTransform.error);
    const patch = moveOnly ? normalizedMove.patch : { ...tokenPatchFromBody(request.body), ...normalizedMove.patch, ...normalizedTransform.patch, ...normalizedVision.patch, ...normalizedLayer.patch, ...normalizedTabletop.patch };
    const candidate = { ...token, ...patch };
    const visionChanged = moved || request.body.width !== undefined || request.body.height !== undefined || Object.keys(normalizedVision.patch).length > 0;
    if ((candidate.visionEnabled || candidate.lamp?.lit) && visionChanged && exceedsSceneVisionBudget(scene.walls, scene.lights, store.state.tokens, scene.id, [candidate])) throw new SceneVisionBudgetError();
    const displaced = moved && (candidate.x !== token.x || candidate.y !== token.y);
    const linksChanged = candidate.actorId !== token.actorId || candidate.imageAssetId !== token.imageAssetId;
    const zoneStep = displaced && store.state.combatZones.length && !linksChanged
      ? { tokenId: token.id, x: token.x, y: token.y, updatedAt: token.updatedAt } : undefined;
    if (displaced) rememberSceneSight(store, scene, [token]);
    Object.assign(token, patch, displaced && turnMovementPatch(store.state.combats, scene, token, candidate, { undo: request.body.undo === true }), { updatedAt: nextRevisionTimestamp(token.updatedAt) });
    if (request.body.actorId === null) delete token.actorId;
    if (request.body.imageAssetId === null) delete token.imageAssetId;
    if (displaced) rememberSceneSight(store, scene, [token]);
    if (zoneStep) observeZoneMoves(store, scene, { beforePositions: [zoneStep], changes: [{ token, x: token.x, y: token.y }] });
    store.save();
    if (scene) {
      const changesAccess = scene.levels && ["actorId", "ownerUserIds", "hidden", "layer"].some((key) => key in patch);
      // Recheck the old owner's sight and retire any previously shared artwork.
      broadcast(createEvent({ campaignId: scene.campaignId, type: moved && !changesAccess ? "token.moved" : "token.updated", targetId: token.id,
        payload: linksChanged ? { ...token, refreshRequired: true } : token }));
    }
    return token;
  });

  app.delete<{ Params: { tokenId: string } }>("/api/v1/tokens/:tokenId", async (request, reply) => {
    const campaignId = campaignIdForToken(store, request.params.tokenId);
    if (!campaignId) return notFound(reply, "Token not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.delete");
    if (allowed !== true) return allowed;
    const index = store.state.tokens.findIndex((item) => item.id === request.params.tokenId);
    if (index < 0) return notFound(reply, "Token not found");
    const userId = currentUserId(store, request.headers)!;
    if (!isTokenVisibleToUser(store, userId, campaignId, store.state.tokens[index]!)) return notFound(reply, "Token not found");
    const deleted = store.state.tokens.splice(index, 1)[0]!;
    store.state.detectionChecks = store.state.detectionChecks.filter((row) => row.tokenId !== deleted.id);
    store.state.tokenFaceSets = store.state.tokenFaceSets.filter((set) => set.tokenId !== deleted.id);
    let encounterReferences = 0;
    let combatantReferences = 0;
    let removedCombats = 0;
    store.state.encounters = store.state.encounters.map((encounter) => {
      if (encounter.campaignId !== campaignId || !encounter.tokenIds.includes(deleted.id)) return encounter;
      encounterReferences += 1;
      return { ...encounter, tokenIds: encounter.tokenIds.filter((tokenId) => tokenId !== deleted.id), updatedAt: nowIso() };
    });
    store.state.combats = store.state.combats
      .map((combat) => {
        if (combat.campaignId !== campaignId || !combat.combatants.some((combatant) => combatant.tokenId === deleted.id)) return combat;
        combatantReferences += combat.combatants.filter((combatant) => combatant.tokenId === deleted.id).length;
        return { ...combat, combatants: combat.combatants.filter((combatant) => combatant.tokenId !== deleted.id), updatedAt: nowIso() };
      })
      .filter((combat) => {
        if (combat.campaignId !== campaignId || combat.combatants.length > 0) return true;
        removedCombats += 1;
        return false;
      });
    const scene = store.state.scenes.find((item) => item.id === deleted.sceneId);
    if (scene?.levels?.arrivals?.includes(deleted.id)) {
      scene.levels.arrivals = scene.levels.arrivals.filter((id) => id !== deleted.id);
      scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    }
    const detached = scene && detachMapReferences(scene, new Set([deleted.id]), nextRevisionTimestamp(scene.updatedAt));
    appendServerAuditLog(store, userId, { campaignId, action: "token.delete", targetType: "token", targetId: deleted.id, before: deleted,
      after: { deleted: true, detachedEncounters: encounterReferences, detachedCombatants: combatantReferences, removedEmptyCombats: removedCombats,
        detachedCoverOverrides: detached?.removedCovers ?? 0, ...(detached?.removedTargets && { detachedTemplateTargets: detached.removedTargets }) } });
    store.save();
    if (scene) broadcast(createEvent({ campaignId: scene.campaignId, type: "token.deleted", targetId: deleted.id, payload: deleted }));
    return deleted;
  });
}
