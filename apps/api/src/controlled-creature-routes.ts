import { reviewedRollConflict } from "./prepared-actor-roll.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import {
  canCampaign,
  canReadActorPrivateData,
  canReadActorPrivateDataById,
  canUpdateActorForUser,
  actorPayloadForUser,
  redactedActorPayload,
} from "./campaign-record-access.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { appendServerAuditLog, type ServerAuditLogInput } from "./server-audit.js";
import { heldDiceConflict, spendHeldDice } from "./held-dice.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createTimestamped,
  type Actor,
  type Combat,
  type EngineEvent,
  type DndControlledCreatureCommandRequest,
  type DndControlledCreatureConcentrationEndRequest,
  type DndControlledCreatureConfirmRequest,
  type DndControlledCreatureCreateRequest,
  type DndControlledCreatureEndRequest,
  type DndControlledCreatureMutationResult,
  type DndControlledCreaturePreview,
  type DndControlledCreatureRecord,
  type DndControlledCreatureRevisionSet,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, endDnd5eSrdConcentration, readDndControlledCreature } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { StateStore } from "./store.js";
import {
  buildDndControlledCreaturePreview,
  commandDndControlledCreature,
  confirmDndControlledCreature,
  controlledCreatureConcentrationReplacementActors,
  controlledCreatureLifecycleRevisions,
  controlledCreatureRevisionMismatch,
  dndControlledCreatureEntries,
  emptyDndControlledCreatureRevisions,
  endDndControlledCreatureRecord,
  transformationRestoreTargets,
  mergeDndControlledCreatureRevisions,
  type ControlledCreatureRevisionMismatch,
} from "./dnd-controlled-creatures.js";
import { syncDnd5eSrdEffectLifecycleToCombat } from "./combat-actor-sync.js";
import {
  type AppliedPreparedControlledCreatureAction,
  applyPreparedControlledCreatureAction,
  preparedControlledCreatureAction,
} from "./controlled-creature-action.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import type { PreparedPreviewReader } from "./prepared-preview.js";
import type { SystemActorParams } from "./system-actor-changes.js";

type CreatureParams = Pick<SystemActorParams, "campaignId" | "systemId">;
interface ControlledCreatureRoutes extends Omit<ContentRouteDependencies, "currentUserId"> {
  readPreparedPreview: PreparedPreviewReader;
  combatPayloadForUser: (store: StateStore, userId: string, combat: Combat) => Combat;
}

export function registerControlledCreatureRoutes(app: FastifyInstance, dependencies: ControlledCreatureRoutes) {
  const { store, broadcast, requireUser, requireCampaignPermission, requireCampaignActiveOrganization } = dependencies;

  function requireLifecycleMember(
    { params, headers }: Pick<FastifyRequest<{ Params: CreatureParams }>, "params" | "headers">,
    reply: FastifyReply,
  ) {
    if (params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Controlled-creature lifecycles are D&D 5.5e-specific");
    const userId = requireUser(store, reply, headers);
    if (typeof userId !== "string") return userId;
    const active = requireCampaignActiveOrganization(store, reply, headers, userId, params.campaignId);
    if (active !== true) return active;
    return store.state.members.some((member) => member.campaignId === params.campaignId && member.userId === userId)
      ? userId
      : forbidden(reply, "Current campaign membership is required for controlled-creature lifecycle changes");
  }

  function activeCreature(
    { campaignId, actorId }: SystemActorParams,
    reply: FastifyReply,
  ): { actor: Actor; record: DndControlledCreatureRecord } | { response: FastifyReply } {
    const actor = store.state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
    if (!actor) return { response: notFound(reply, "Controlled creature not found") };
    const record = actor.systemId === DND_5E_SRD_SYSTEM_ID ? readDndControlledCreature(actor) : undefined;
    if (record?.status !== "active") return { response: conflict(reply, "Controlled creature is not active") };
    return { actor, record };
  }

  function saveLifecycle(userId: string, result: DndControlledCreatureMutationResult, audit: ServerAuditLogInput) {
    appendServerAuditLog(store, userId, audit);
    store.save();
    broadcastControlledCreatureMutation(broadcast, userId, result);
    return controlledCreatureMutationPayload(store, userId, result, dependencies.combatPayloadForUser);
  }

  app.get<{ Params: CreatureParams }>("/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures", async (request, reply) => {
    if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Controlled-creature lifecycles are D&D 5.5e-specific");
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return {
      records: dndControlledCreatureEntries(store.state, request.params.campaignId)
        .filter(
          ({ actor, record }) =>
            record.controllerUserId === userId || record.ownerUserId === userId || canReadActorPrivateData(store, userId, actor.campaignId, actor),
        )
        .map(({ actor, record }) => ({
          actor: actorPayloadForUser(store, userId, actor),
          record: creatureRecordForUser(store, userId, record),
          requiredRevisions: controlledCreatureLifecycleRevisions(store.state, actor),
        })),
    };
  });

  app.post<{ Params: CreatureParams; Body: DndControlledCreatureCreateRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures/preview",
    async (request, reply): Promise<DndControlledCreaturePreview | FastifyReply> => {
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Controlled-creature lifecycles are D&D 5.5e-specific");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
      if (activeOrganization !== true) return activeOrganization;
      const parsed = controlledCreatureCreateRequest(request.body);
      if (!parsed) return badRequest(reply, "Controlled-creature request is incomplete");
      const authorized = authorizeControlledCreaturePreparation(store, userId, request.params.campaignId, parsed);
      if (authorized !== true) return forbidden(reply, authorized);
      if (parsed.originatingAction) {
        const reviewed = preparedControlledCreatureAction(dependencies, request.headers, userId, request.params.campaignId, parsed);
        if ("error" in reviewed) return conflict(reply, reviewed.error);
      }
      return buildDndControlledCreaturePreview(store.state, request.params.campaignId, parsed);
    },
  );

  app.post<{ Params: CreatureParams; Body: DndControlledCreatureConfirmRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures",
    async (request, reply): Promise<DndControlledCreatureMutationResult | FastifyReply> => {
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Controlled-creature lifecycles are D&D 5.5e-specific");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Controlled-creature confirmation requires an Idempotency-Key header");
      const parsed = controlledCreatureConfirmRequest(request.body);
      if (!parsed) return badRequest(reply, "Controlled-creature confirmation is incomplete");
      const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
      if (activeOrganization !== true) return activeOrganization;
      const authorized = authorizeControlledCreaturePreparation(store, userId, request.params.campaignId, parsed.request);
      if (authorized !== true) return forbidden(reply, authorized);
      const reviewedAction = parsed.request.originatingAction
        ? preparedControlledCreatureAction(dependencies, request.headers, userId, request.params.campaignId, parsed.request)
        : undefined;
      if (reviewedAction && "error" in reviewedAction) return conflict(reply, reviewedAction.error);
      if (
        parsed.request.originatingAction &&
        store.state.auditLogs.some(
          (log) =>
            log.campaignId === request.params.campaignId &&
            (log.action === "actor.controlledCreatureCreated" || log.action === "actor.controlledCreatureTransformed") &&
            isRecord(log.after) &&
            log.after.preparedPreviewKey === parsed.request.originatingAction?.preparedPreviewKey,
        )
      ) {
        return conflict(reply, "This prepared controlled-creature action was already confirmed");
      }
      const preview = buildDndControlledCreaturePreview(store.state, request.params.campaignId, parsed.request);
      if (!preview.ready) return reply.code(409).send({ error: "manual_review_required", message: preview.summary, preview });
      if (parsed.previewToken !== preview.previewToken)
        return reply.code(409).send({ error: "stale_preview", message: "Controlled-creature preview changed. Review and confirm again.", preview });
      const mismatch = controlledCreatureRevisionMismatch(store.state, parsed.expectedUpdatedAt, preview.requiredRevisions);
      if (mismatch) return controlledCreatureStaleWrite(reply, mismatch);
      const replacementActors = controlledCreatureConcentrationReplacementActors(store.state, request.params.campaignId, parsed.request);
      const replacementEntries = dndControlledCreatureEntries(store.state, request.params.campaignId).filter(({ actor }) =>
        replacementActors.some((candidate) => candidate.id === actor.id),
      );
      if (
        replacementEntries.some(
          ({ actor, record }) =>
            record.controllerUserId !== userId && record.ownerUserId !== userId && !canUpdateActorForUser(store, userId, actor),
        )
      )
        return forbidden(reply, "Missing permission for a concentration-linked controlled creature");
      if (reviewedAction && "value" in reviewedAction) {
        const activeCombat = store.state.combats.find((candidate) => candidate.campaignId === request.params.campaignId && candidate.active);
        const mismatch = reviewedRollConflict(store.state, request.params.campaignId, reviewedAction.value, activeCombat);
        const spent = mismatch ?? heldDiceConflict(store, request.params.campaignId, userId, parsed.request.originatingAction!.preparedPreviewKey);
        if (spent) return conflict(reply, spent);
      }

      let nextState = structuredClone(store.state);
      let appliedAction: AppliedPreparedControlledCreatureAction | undefined;
      if (reviewedAction && "value" in reviewedAction) {
        try {
          appliedAction = applyPreparedControlledCreatureAction(nextState, request.params.campaignId, userId, reviewedAction.value);
          nextState = appliedAction.state;
          spendHeldDice({ state: nextState }, request.params.campaignId, userId, parsed.request.originatingAction!.preparedPreviewKey);
        } catch (error) {
          return conflict(reply, error instanceof Error ? error.message : "Prepared D&D action could not be committed");
        }
        const unauthorizedActorId = appliedAction.updatedActorIds.find((actorId) => {
          const currentActor = store.state.actors.find(
            (candidate) => candidate.id === actorId && candidate.campaignId === request.params.campaignId,
          );
          return currentActor && !canUpdateActorForUser(store, userId, currentActor);
        });
        if (unauthorizedActorId) return forbidden(reply, "Missing permission: actor.update");
      }
      const cleanupResults: DndControlledCreatureMutationResult[] = [];
      for (const replacement of controlledCreatureConcentrationReplacementActors(nextState, request.params.campaignId, parsed.request)) {
        cleanupResults.push(endDndControlledCreatureRecord(nextState, replacement, "concentration_ended"));
      }
      let primaryResult: DndControlledCreatureMutationResult;
      try {
        primaryResult = confirmDndControlledCreature(nextState, request.params.campaignId, parsed);
      } catch (error) {
        return conflict(reply, error instanceof Error ? error.message : "Controlled-creature confirmation could not be completed");
      }
      if (appliedAction) {
        const sourceActor = nextState.actors.find(
          (candidate) => candidate.id === appliedAction?.sourceActorId && candidate.campaignId === request.params.campaignId,
        );
        if (sourceActor && !primaryResult.actors.some((candidate) => candidate.id === sourceActor.id)) primaryResult.actors.push(sourceActor);
      }
      const result = mergeControlledCreatureMutationResults(primaryResult, cleanupResults);
      nextState.auditLogs.push(
        createTimestamped("audit", {
          campaignId: request.params.campaignId,
          actorUserId: userId,
          actorType: "user" as const,
          action: result.action === "transformed" ? "actor.controlledCreatureTransformed" : "actor.controlledCreatureCreated",
          targetType: "actor",
          targetId: primaryResult.records[0]?.linkedActorId,
          before: { previewToken: parsed.previewToken, expectedUpdatedAt: parsed.expectedUpdatedAt },
          after: {
            action: result.action,
            recordIds: result.records.map((record) => record.id),
            actorIds: result.records.map((record) => record.linkedActorId),
            tokenIds: result.records.flatMap((record) => record.linkedTokenIds),
            ...(parsed.request.originatingAction
              ? { preparedPreviewKey: parsed.request.originatingAction.preparedPreviewKey, originatingAction: parsed.request.originatingAction }
              : {}),
          },
        }),
      );
      store.replace(nextState);
      for (const cleanup of cleanupResults) broadcastControlledCreatureMutation(broadcast, userId, cleanup);
      broadcastControlledCreatureMutation(broadcast, userId, primaryResult);
      if (appliedAction) {
        const sourceActor = store.state.actors.find(
          (candidate) => candidate.id === appliedAction?.sourceActorId && candidate.campaignId === request.params.campaignId,
        );
        if (sourceActor && !primaryResult.actors.some((candidate) => candidate.id === sourceActor.id))
          broadcastActorUpdated(broadcast, sourceActor);
        for (const roll of appliedAction.rolls)
          broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
        for (const message of appliedAction.chatMessages)
          broadcast(
            createEvent({
              campaignId: message.campaignId,
              type: "chat.message.created",
              actorUserId: userId,
              targetId: message.id,
              payload: message,
            }),
          );
      }
      return controlledCreatureMutationPayload(store, userId, result, dependencies.combatPayloadForUser);
    },
  );

  app.post<{ Params: SystemActorParams; Body: DndControlledCreatureCommandRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures/:actorId/command",
    async (request, reply): Promise<DndControlledCreatureMutationResult | FastifyReply> => {
      const userId = requireLifecycleMember(request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Controlled-creature commands require an Idempotency-Key header");
      if (!controlledCreatureRevisionSet(request.body?.expectedUpdatedAt))
        return badRequest(reply, "expectedUpdatedAt must contain every controlled-creature revision collection");
      if (request.body.note !== undefined && (typeof request.body.note !== "string" || request.body.note.length > 500))
        return badRequest(reply, "Command note must be 500 characters or fewer");
      const entry = activeCreature(request.params, reply);
      if ("response" in entry) return entry.response;
      const { actor } = entry;
      if (entry.record.controllerUserId !== userId && !canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Only the controller or an actor editor can command this creature");
      const actorOnly = emptyDndControlledCreatureRevisions();
      actorOnly.actors[actor.id] = actor.updatedAt;
      const mismatch = controlledCreatureRevisionMismatch(store.state, request.body.expectedUpdatedAt, actorOnly);
      if (mismatch) return controlledCreatureStaleWrite(reply, mismatch);
      const result = commandDndControlledCreature(actor, userId, request.body);
      if ("error" in result) return conflict(reply, result.error);
      return saveLifecycle(userId, result, {
        campaignId: actor.campaignId,
        action: "actor.controlledCreatureCommanded",
        targetType: "actor",
        targetId: actor.id,
        before: { updatedAt: actorOnly.actors[actor.id] },
        after: result.records[0]?.lastCommand,
      });
    },
  );

  app.post<{ Params: SystemActorParams; Body: DndControlledCreatureEndRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures/:actorId/end",
    async (request, reply): Promise<DndControlledCreatureMutationResult | FastifyReply> => {
      const userId = requireLifecycleMember(request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Controlled-creature cleanup requires an Idempotency-Key header");
      if (!controlledCreatureRevisionSet(request.body?.expectedUpdatedAt))
        return badRequest(reply, "expectedUpdatedAt must contain every controlled-creature revision collection");
      if (request.body.reason !== "dismissed" && request.body.reason !== "expired")
        return badRequest(reply, "Cleanup reason must be dismissed or expired");
      const entry = activeCreature(request.params, reply);
      if ("response" in entry) return entry.response;
      const { actor } = entry;
      if (entry.record.controllerUserId !== userId && entry.record.ownerUserId !== userId && !canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Only the controller, owner, or an actor editor can end this lifecycle");
      const required = controlledCreatureLifecycleRevisions(store.state, actor);
      const mismatch = controlledCreatureRevisionMismatch(store.state, request.body.expectedUpdatedAt, required);
      if (mismatch) return controlledCreatureStaleWrite(reply, mismatch);
      let result: DndControlledCreatureMutationResult;
      try {
        result = endDndControlledCreatureRecord(store.state, actor, request.body.reason);
      } catch (error) {
        return conflict(reply, error instanceof Error ? error.message : "Controlled-creature cleanup could not be completed");
      }
      return saveLifecycle(userId, result, {
        campaignId: actor.campaignId,
        action:
          request.body.reason === "expired"
            ? "actor.controlledCreatureExpired"
            : result.action === "reverted"
              ? "actor.controlledCreatureReverted"
              : "actor.controlledCreatureDismissed",
        targetType: "actor",
        targetId: actor.id,
        before: { record: entry.record, expectedUpdatedAt: request.body.expectedUpdatedAt },
        after: { action: result.action, removedActorIds: result.removedActorIds, removedTokenIds: result.removedTokenIds },
      });
    },
  );

  app.post<{ Params: CreatureParams; Body: DndControlledCreatureConcentrationEndRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/controlled-creatures/concentration/end",
    async (request, reply): Promise<DndControlledCreatureMutationResult | FastifyReply> => {
      const userId = requireLifecycleMember(request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Concentration cleanup requires an Idempotency-Key header");
      if (!controlledCreatureRevisionSet(request.body?.expectedUpdatedAt))
        return badRequest(reply, "expectedUpdatedAt must contain every controlled-creature revision collection");
      if (typeof request.body.sourceActorId !== "string" || typeof request.body.groupId !== "string" || !request.body.groupId.trim())
        return badRequest(reply, "sourceActorId and groupId are required");
      if (request.body.reason !== undefined && (typeof request.body.reason !== "string" || request.body.reason.length > 500))
        return badRequest(reply, "Reason must be 500 characters or fewer");
      const sourceActor = store.state.actors.find(
        (actor) =>
          actor.id === request.body.sourceActorId && actor.campaignId === request.params.campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID,
      );
      if (!sourceActor) return notFound(reply, "Concentration source actor not found");
      if (!canUpdateActorForUser(store, userId, sourceActor)) return forbidden(reply, "Missing permission: actor.update");
      const entries = dndControlledCreatureEntries(store.state, request.params.campaignId).filter(
        ({ record }) =>
          record.status === "active" &&
          record.concentration?.sourceActorId === sourceActor.id &&
          record.concentration.groupId === request.body.groupId,
      );
      if (entries.length === 0) return conflict(reply, "No active controlled creatures use this concentration group");
      if (
        entries.some(
          ({ actor, record }) =>
            record.controllerUserId !== userId && record.ownerUserId !== userId && !canUpdateActorForUser(store, userId, actor),
        )
      )
        return forbidden(reply, "Missing permission for a concentration-linked controlled creature");

      const lifecycle = endDnd5eSrdConcentration(
        store.state.actors.filter((actor) => actor.campaignId === sourceActor.campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID),
        sourceActor.id,
      );
      const required = emptyDndControlledCreatureRevisions();
      required.actors[sourceActor.id] = sourceActor.updatedAt;
      for (const { actor } of entries) mergeDndControlledCreatureRevisions(required, controlledCreatureLifecycleRevisions(store.state, actor));
      for (const update of lifecycle.actorUpdates) {
        const actor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === sourceActor.campaignId);
        if (actor) required.actors[actor.id] = actor.updatedAt;
      }
      for (const combat of store.state.combats.filter((candidate) => candidate.campaignId === sourceActor.campaignId && candidate.active))
        required.combats[combat.id] = combat.updatedAt;
      const mismatch = controlledCreatureRevisionMismatch(store.state, request.body.expectedUpdatedAt, required);
      if (mismatch) return controlledCreatureStaleWrite(reply, mismatch);

      try {
        for (const { actor, record } of entries) transformationRestoreTargets(store.state, actor, record);
      } catch (error) {
        return conflict(reply, error instanceof Error ? error.message : "Transformation dependencies changed.");
      }
      const updatedActors: Actor[] = [];
      for (const update of lifecycle.actorUpdates) {
        const actor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === sourceActor.campaignId);
        if (!actor) continue;
        actor.data = update.after;
        actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
        updatedActors.push(actor);
      }
      const changedCombats = store.state.combats.filter(
        (combat) => combat.campaignId === sourceActor.campaignId && combat.active && syncDnd5eSrdEffectLifecycleToCombat(combat, lifecycle),
      );
      for (const combat of changedCombats) combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
      const combined: DndControlledCreatureMutationResult = {
        action: "concentration_ended",
        records: [],
        actors: [],
        tokens: [],
        combats: [],
        removedActorIds: [],
        removedTokenIds: [],
      };
      for (const entry of entries) {
        const current = store.state.actors.find((actor) => actor.id === entry.actor.id);
        if (!current) continue;
        const ended = endDndControlledCreatureRecord(store.state, current, "concentration_ended");
        combined.records.push(...ended.records);
        combined.actors.push(...ended.actors);
        combined.tokens.push(...ended.tokens);
        combined.combats.push(...ended.combats);
        combined.removedActorIds.push(...ended.removedActorIds);
        combined.removedTokenIds.push(...ended.removedTokenIds);
      }
      combined.actors.push(...updatedActors.filter((actor) => store.state.actors.includes(actor)));
      combined.combats.push(...changedCombats);
      combined.actors = [...new Map(combined.actors.map((actor) => [actor.id, actor])).values()];
      combined.combats = [...new Map(combined.combats.map((combat) => [combat.id, combat])).values()];
      combined.removedActorIds = [...new Set(combined.removedActorIds)];
      combined.removedTokenIds = [...new Set(combined.removedTokenIds)];
      return saveLifecycle(userId, combined, {
        campaignId: sourceActor.campaignId,
        action: "actor.controlledCreatureConcentrationEnded",
        targetType: "actor",
        targetId: sourceActor.id,
        before: {
          groupId: request.body.groupId,
          controlledRecordIds: entries.map(({ record }) => record.id),
          expectedUpdatedAt: request.body.expectedUpdatedAt,
        },
        after: {
          reason: request.body.reason?.trim() || "concentration ended",
          removedActorIds: combined.removedActorIds,
          removedTokenIds: combined.removedTokenIds,
        },
      });
    },
  );
}

function controlledCreatureCreateRequest(value: unknown): DndControlledCreatureCreateRequest | undefined {
  if (
    !isRecord(value) ||
    !isRecord(value.source) ||
    !isRecord(value.actor) ||
    !isRecord(value.actor.data) ||
    !isRecord(value.duration) ||
    !isRecord(value.initiative) ||
    !isRecord(value.command)
  )
    return undefined;
  return value as unknown as DndControlledCreatureCreateRequest;
}

function controlledCreatureConfirmRequest(value: unknown): DndControlledCreatureConfirmRequest | undefined {
  if (!isRecord(value) || typeof value.previewToken !== "string") return undefined;
  const request = controlledCreatureCreateRequest(value.request);
  if (!request || !controlledCreatureRevisionSet(value.expectedUpdatedAt)) return undefined;
  return { request, previewToken: value.previewToken, expectedUpdatedAt: value.expectedUpdatedAt };
}

function controlledCreatureRevisionSet(value: unknown): value is DndControlledCreatureRevisionSet {
  if (!isRecord(value)) return false;
  for (const collection of ["actors", "items", "tokens", "combats", "scenes", "encounters"] as const) {
    const revisions = value[collection];
    if (!isRecord(revisions) || Object.values(revisions).some((revision) => typeof revision !== "string" || !Number.isFinite(Date.parse(revision))))
      return false;
  }
  return true;
}

function authorizeControlledCreaturePreparation(
  store: StateStore,
  userId: string,
  campaignId: string,
  request: DndControlledCreatureCreateRequest,
): true | string {
  const sourceActor = store.state.actors.find((actor) => actor.id === request.source.actorId && actor.campaignId === campaignId);
  const controllerActor = store.state.actors.find((actor) => actor.id === request.controllerActorId && actor.campaignId === campaignId);
  if (!sourceActor || !controllerActor) return "Source and controller actors must belong to this campaign";
  if (!canReadActorPrivateData(store, userId, campaignId, sourceActor) || !canReadActorPrivateData(store, userId, campaignId, controllerActor))
    return "Missing permission: actor.readPrivate";
  if (!canUpdateActorForUser(store, userId, sourceActor) || !canUpdateActorForUser(store, userId, controllerActor))
    return "Missing permission: actor.update";
  if (!activeCampaignSeat(store.state, campaignId, request.controllerUserId) || !activeCampaignSeat(store.state, campaignId, request.ownerUserId))
    return "Controller and owner must be active campaign members";
  if ((request.controllerUserId !== userId || request.ownerUserId !== userId) && !canCampaign(store, userId, campaignId, "campaign.update"))
    return "Only a campaign editor can assign another controller or owner";
  if (request.kind === "transformation") {
    const target = store.state.actors.find((actor) => actor.id === request.targetActorId && actor.campaignId === campaignId);
    if (!target || !canUpdateActorForUser(store, userId, target)) return "Missing permission to transform the target actor";
  } else {
    if (!canCampaign(store, userId, campaignId, "actor.create")) return "Missing permission: actor.create";
    if (!canCampaign(store, userId, campaignId, "token.create")) return "Missing permission: token.create";
    if (!canCampaign(store, userId, campaignId, "scene.update")) return "Missing permission: scene.update";
  }
  if (request.combatId && !canCampaign(store, userId, campaignId, "combat.manage")) return "Missing permission: combat.manage";
  return true;
}

function controlledCreatureStaleWrite(reply: FastifyReply, mismatch: ControlledCreatureRevisionMismatch): FastifyReply {
  return reply
    .code(409)
    .send({
      error: "conflict",
      code: "stale_write",
      message: `${mismatch.collection} record ${mismatch.id} changed after this lifecycle was previewed. Review the latest state and retry.`,
      resourceType: mismatch.collection,
      resourceId: mismatch.id,
      expectedUpdatedAt: mismatch.expectedUpdatedAt,
      currentUpdatedAt: mismatch.currentUpdatedAt,
      // A controller can update the lifecycle without access to each linked record.
      current: mismatch.currentUpdatedAt === undefined ? { deleted: true } : { id: mismatch.id, updatedAt: mismatch.currentUpdatedAt },
    });
}

function creatureRecordForUser(store: StateStore, userId: string, record: DndControlledCreatureRecord): DndControlledCreatureRecord {
  if (!record.transformation || canReadActorPrivateDataById(store, userId, record.campaignId, record.linkedActorId)) return record;
  const { transformation: _privateSnapshot, ...publicRecord } = record;
  return publicRecord;
}

/** Resolve sheet access from current state, including when a command returns its stored receipt. */
export function controlledCreatureMutationPayload(
  store: StateStore,
  userId: string,
  result: DndControlledCreatureMutationResult,
  combatPayloadForUser: ControlledCreatureRoutes["combatPayloadForUser"],
): DndControlledCreatureMutationResult {
  return {
    ...result,
    combats: result.combats.map((combat) => combatPayloadForUser(store, userId, combat)),
    records: result.records.map((record) => creatureRecordForUser(store, userId, record)),
    actors: result.actors.map((actor) =>
      canReadActorPrivateDataById(store, userId, actor.campaignId, actor.id) ? actor : redactedActorPayload(actor),
    ),
  };
}

function mergeControlledCreatureMutationResults(
  primary: DndControlledCreatureMutationResult,
  secondary: DndControlledCreatureMutationResult[],
): DndControlledCreatureMutationResult {
  const unique = <T extends { id: string }>(items: T[]): T[] => [...new Map(items.map((item) => [item.id, item])).values()];
  return {
    ...primary,
    records: unique([...secondary.flatMap((result) => result.records), ...primary.records]),
    actors: unique([...secondary.flatMap((result) => result.actors), ...primary.actors]),
    tokens: unique([...secondary.flatMap((result) => result.tokens), ...primary.tokens]),
    combats: unique([...secondary.flatMap((result) => result.combats), ...primary.combats]),
    removedActorIds: [...new Set([...secondary.flatMap((result) => result.removedActorIds), ...primary.removedActorIds])],
    removedTokenIds: [...new Set([...secondary.flatMap((result) => result.removedTokenIds), ...primary.removedTokenIds])],
  };
}

function broadcastControlledCreatureMutation(
  broadcast: (event: EngineEvent) => void,
  userId: string,
  result: DndControlledCreatureMutationResult,
): void {
  const campaignId = result.records[0]?.campaignId;
  if (!campaignId) return;
  const createdActorIds = new Set(
    result.action === "created" ? result.records.filter((record) => record.kind !== "transformation").map((record) => record.linkedActorId) : [],
  );
  for (const actor of result.actors) {
    broadcast(
      createEvent({
        campaignId,
        type: createdActorIds.has(actor.id) ? "actor.created" : "actor.updated",
        actorUserId: userId,
        targetId: actor.id,
        payload: actor,
      }),
    );
  }
  for (const token of result.tokens) {
    broadcast(createEvent({ campaignId, type: "token.created", actorUserId: userId, targetId: token.id, payload: token }));
  }
  for (const actorId of result.removedActorIds) {
    broadcast(createEvent({ campaignId, type: "actor.deleted", actorUserId: userId, targetId: actorId, payload: { id: actorId } }));
  }
  for (const tokenId of result.removedTokenIds) {
    broadcast(createEvent({ campaignId, type: "token.deleted", actorUserId: userId, targetId: tokenId, payload: { id: tokenId } }));
  }
  for (const combat of result.combats) {
    broadcast(createEvent({ campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
  }
}
