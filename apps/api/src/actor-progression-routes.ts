import { captureAdvancement, recordAdvancement } from "./character-history.js";
import { findSystemActor } from "./system-actor-access.js";
import { dispatchRuleAction } from "./table-rule-actions.js";
import { clearPotionMarkers, potionTrackerRevision } from "./potion-tracker.js";
import { UnsupportedSystemCapabilityError, advancementOptionsForActor, applySystemAdvancement, applySystemRest } from "./system-catalog.js";
import { canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { isStringRecord, isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { heldDiceConflict, spendHeldDice } from "./held-dice.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { ownedItemRevisionMismatch } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, type Item } from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  DND_5E_SRD_SYSTEM_ID,
  type SystemRestResult,
  type SystemRestType,
  dnd5eSrdSpellcastingClassProfile,
  type Dnd5eSrdAdvancementPreviewRequest,
  type Dnd5eSrdRestPreviewRequest,
  DND_5E_SRD_VERSION,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { dnd5eSrdAdvancementPath, actorAdvancementInfo, pendingAdvancementForActor } from "./actor-advancement.js";
import { dnd5eSrdSpellAdvancementPlanFromValue, planAdvancementSpells, planHomebrewAbilities, writeAdvancementSpells } from "./advancement-spells.js";
import type { AuthenticatedCampaignRoutes, MomentRouteDependencies } from "./campaign-route-types.js";
import { restMoment } from "./map-moments.js";
import { actorSpellItems, nextSpellRevision } from "./actor-spells.js";
import {
  saveActorChange,
  staleActorRevision,
  actorChangePayload,
  requireSystemActorEditor,
  type ActorEditor,
  type ReviewedActorRoutes,
  type SystemActorParams,
} from "./system-actor-changes.js";

interface ReviewFields {
  expectedUpdatedAt?: string;
  preparedPreviewKey?: string;
}
interface AdvanceFields extends ReviewFields {
  optionId?: string;
  featId?: string;
  abilityChoices?: Record<string, number>;
  multiclassInto?: string;
  subclassId?: string;
  weaponMasteryChoices?: string[];
  hitPointMode?: "fixed" | "roll";
}
interface RestFields extends ReviewFields {
  restType?: SystemRestType;
  arcaneRecovery?: Record<string, number>;
  hitDice?: Array<{ className?: string }>;
}

type ProgressionRoutes = ReviewedActorRoutes & MomentRouteDependencies & Pick<AuthenticatedCampaignRoutes, "requireCampaignPermission">;
type ReviewOperation = "advancement" | "rest";
type ReviewRequest = Pick<FastifyRequest<{ Params: SystemActorParams; Body: ReviewFields }>, "params" | "headers" | "body">;

interface ReviewedProgression {
  key: string;
  proposedData: Record<string, unknown>;
  details: Record<string, unknown>;
  preparation: Record<string, unknown> & { actorUpdatedAt: string; request: Record<string, unknown> };
}

function reviewedAdvancement(store: StateStore, editor: ActorEditor, review: ReviewedProgression, reply: FastifyReply) {
  const { actor } = editor;
  const { preparation } = review;
  let spellItems: Item[] = [];
  const storedSpellAdvancement = dnd5eSrdSpellAdvancementPlanFromValue(review.details.spellAdvancement);
  const requestHasSpellAdvancement =
    preparation.request.wizardSpellbookRecovery !== undefined || preparation.request.classCantripChoices !== undefined || preparation.request.wizardSpellbookAdditions !== undefined || preparation.request.classPreparedSpellChoices !== undefined;
  if (requestHasSpellAdvancement !== Boolean(storedSpellAdvancement)) {
    return { response: conflict(reply, "Prepared spell advancement is invalid; preview the advancement again") };
  }
  const preparedClassName = typeof preparation.request.className === "string" ? preparation.request.className : undefined;
  const preparedPath = dnd5eSrdAdvancementPath(actor, preparedClassName);
  const requiresSpellAdvancement = Boolean(dnd5eSrdSpellcastingClassProfile(preparedPath.className, preparedPath.nextClassLevel));
  if (requiresSpellAdvancement !== Boolean(storedSpellAdvancement)) {
    return { response: conflict(reply, "Prepared advancement is missing mandatory spell choices; preview the advancement again") };
  }
  if (storedSpellAdvancement) {
    if (!isStringRecord(preparation.itemUpdatedAt))
      return { response: conflict(reply, "Prepared spell advancement is missing exact item revisions; preview the advancement again") };
    if (
      hashStableJson(preparation.request.classCantripChoices ?? []) !== hashStableJson(storedSpellAdvancement.cantripIds ?? []) ||
      hashStableJson(preparation.request.wizardSpellbookRecovery ?? []) !== hashStableJson(storedSpellAdvancement.wizardSpellbookRecovery ?? []) ||
      hashStableJson(preparation.request.wizardSpellbookAdditions ?? []) !== hashStableJson(storedSpellAdvancement.wizardSpellbookAdditions) ||
      hashStableJson(preparation.request.classPreparedSpellChoices ?? []) !== hashStableJson(storedSpellAdvancement.preparedSpellIds)
    ) {
      return { response: conflict(reply, "Prepared spell choices do not match the reviewed advancement; preview the advancement again") };
    }
    spellItems = actorSpellItems(store, actor);
    const itemMismatch = ownedItemRevisionMismatch(spellItems, preparation.itemUpdatedAt);
    if (itemMismatch) {
      return {
        response: reply
          .code(409)
          .send({
            error: "conflict",
            code: "stale_write",
            message: `${itemMismatch.name} changed after spell advancement was reviewed; preview the advancement again.`,
            resourceType: "item",
            resourceId: itemMismatch.id,
            expectedUpdatedAt: preparation.itemUpdatedAt[itemMismatch.id],
            currentUpdatedAt: itemMismatch.updatedAt,
          }),
      };
    }
  }
  const pending = pendingAdvancementForActor(store, actor);
  if (
    !pending || pending.status !== "ready" || pending.preparedPreviewKey !== review.key ||
    !isRecord(preparation.pendingAdvancement) || pending.id !== preparation.pendingAdvancement.id ||
    pending.actorUpdatedAt !== preparation.actorUpdatedAt ||
    hashStableJson(pending.request) !== hashStableJson(preparation.request)
  ) {
    return { response: conflict(reply, "Prepared advancement was cancelled or replaced; preview the advancement again") };
  }
  if (preparation.actorUpdatedAt !== actor.updatedAt) {
    return { response: staleActorRevision(store, reply, editor, preparation.actorUpdatedAt) };
  }

  if (
    storedSpellAdvancement &&
    (preparedPath.className.toLowerCase() !== storedSpellAdvancement.className.toLowerCase() ||
      preparedPath.nextClassLevel !== storedSpellAdvancement.classLevel)
  ) {
    return { response: conflict(reply, "Prepared spell advancement no longer matches the class advancement; preview the advancement again") };
  }
  return {
    prepared: {
      path: preparedPath,
      proposedData: review.proposedData,
      request: preparation.request as unknown as Omit<Dnd5eSrdAdvancementPreviewRequest, "actor" | "serverAlwaysPreparedSpellIds">,
      roll: isRecord(preparation.advancementRoll) ? (preparation.advancementRoll as unknown as ReturnType<typeof rollFormula>) : undefined,
      spellAdvancement: storedSpellAdvancement,
      spellItems,
    },
  };
}

function reviewedRest(store: StateStore, editor: ActorEditor, review: ReviewedProgression, reply: FastifyReply) {
  const { preparation, details } = review;
  if (
    (preparation.request.restType !== "short" && preparation.request.restType !== "long") ||
    !isRecord(details.recovered) ||
    !Array.isArray(details.removedConditions) ||
    details.removedConditions.some((condition) => !isRecord(condition))
  ) {
    return { response: conflict(reply, "Prepared rest preview is invalid; preview the rest again") };
  }
  if (preparation.actorUpdatedAt !== editor.actor.updatedAt) {
    return { response: staleActorRevision(store, reply, editor, preparation.actorUpdatedAt) };
  }
  if (preparation.combatUpdatedAt !== potionTrackerRevision(store, editor.actor)) {
    return { response: conflict(reply, "The combat tracker changed. Review the rest again.") };
  }
  return {
    prepared: {
      request: preparation.request as unknown as Omit<Dnd5eSrdRestPreviewRequest, "actor">,
      proposedData: review.proposedData,
      recovered: details.recovered,
      removedConditions: details.removedConditions as SystemRestResult["removedConditions"],
    },
  };
}

export function registerActorProgressionRoutes(app: FastifyInstance, dependencies: ProgressionRoutes) {
  const { store, broadcast, requireUser, requireCampaignPermission, readPreparedPreview } = dependencies;

  /** SRD commits must use reviewed results, including all rolls. Other systems support direct commands. */
  function readProgressionReview(
    editor: ActorEditor,
    request: ReviewRequest,
    reply: FastifyReply,
    operation: ReviewOperation,
  ): { review?: ReviewedProgression } | { response: FastifyReply } {
    const { actor, userId } = editor;
    const { preparedPreviewKey, expectedUpdatedAt } = request.body ?? {};
    const required = actor.systemId === DND_5E_SRD_SYSTEM_ID;
    if (required && (typeof preparedPreviewKey !== "string" || !preparedPreviewKey.trim())) {
      return { response: badRequest(reply, `D&D ${operation} must commit a preparedPreviewKey from a reviewed ${operation} preview`) };
    }
    if (required && (typeof expectedUpdatedAt !== "string" || !expectedUpdatedAt.trim())) {
      return { response: badRequest(reply, `D&D ${operation} requires the exact reviewed actor revision`) };
    }
    if (expectedUpdatedAt !== undefined) {
      if (typeof expectedUpdatedAt !== "string" || !expectedUpdatedAt.trim())
        return { response: badRequest(reply, "expectedUpdatedAt must be a non-empty string") };
      if (expectedUpdatedAt !== actor.updatedAt) return { response: staleActorRevision(store, reply, editor, expectedUpdatedAt) };
    }
    if (preparedPreviewKey === undefined) return {};
    if (typeof preparedPreviewKey !== "string" || !preparedPreviewKey.trim())
      return { response: badRequest(reply, "preparedPreviewKey must be a non-empty string") };
    const path = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}/rules-preview`;
    const result = readPreparedPreview(store, request.headers, { userId, key: preparedPreviewKey, path });
    if ("reason" in result)
      return { response: conflict(reply, `Prepared ${operation} preview is ${result.reason}; preview the ${operation} again`) };
    const stored = result.value;
    if (
      !isRecord(stored) ||
      stored.operation !== operation ||
      stored.status !== "ready" ||
      stored.actorId !== actor.id ||
      !isRecord(stored.proposedData) ||
      !isRecord(stored.preparation) ||
      (operation === "rest" && !isRecord(stored.details))
    ) {
      return { response: conflict(reply, `Prepared ${operation} is not ready to commit; preview the ${operation} again`) };
    }
    const spent = heldDiceConflict(store, actor.campaignId, userId, preparedPreviewKey);
    if (spent) return { response: conflict(reply, spent) };
    const preparation = stored.preparation;
    const { actorUpdatedAt, request: reviewedRequest } = preparation;
    if (
      (preparation.preparedPreviewKey ?? preparation.idempotencyKey) !== preparedPreviewKey ||
      typeof actorUpdatedAt !== "string" ||
      !isRecord(reviewedRequest) ||
      reviewedRequest.operation !== operation
    ) {
      return { response: conflict(reply, `Prepared ${operation} preview is invalid; preview the ${operation} again`) };
    }
    return {
      review: {
        key: preparedPreviewKey,
        proposedData: stored.proposedData,
        details: isRecord(stored.details) ? stored.details : {},
        preparation: { ...preparation, actorUpdatedAt, request: reviewedRequest },
      },
    };
  }

  app.get<{ Params: SystemActorParams; Querystring: { include?: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/advancement", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    return actorAdvancementInfo(store, actor, request.query.include === "progression");
  });

  app.delete<{ Params: SystemActorParams; Body: { pendingAdvancementId?: string; expectedUpdatedAt?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/advancement/pending",
    async (request, reply) => {
      const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
      if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID) return notFound(reply, "D&D actor not found");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Cancelling pending advancement requires an Idempotency-Key header");
      const pendingAdvancementId = normalizeNonEmptyString(request.body?.pendingAdvancementId);
      if (!pendingAdvancementId) return badRequest(reply, "pendingAdvancementId is required");
      const pending = pendingAdvancementForActor(store, actor);
      if (!pending) return notFound(reply, "Pending advancement not found");
      if (pending.id !== pendingAdvancementId) {
        if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return notFound(reply, "Pending advancement not found");
        return conflict(reply, "Saved advancement was replaced. Review the latest choices before cancelling.");
      }
      const { expectedUpdatedAt } = request.body;
      if (!expectedUpdatedAt) return badRequest(reply, "expectedUpdatedAt is required");
      if (expectedUpdatedAt !== actor.updatedAt) return staleActorRevision(store, reply, { actor, userId }, expectedUpdatedAt);
      store.state.pendingAdvancements = store.state.pendingAdvancements.filter((candidate) => candidate !== pending);
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "actor.advancementCancelled",
        targetType: "actor",
        targetId: actor.id,
        before: { pendingAdvancementId: pending.id, preparedPreviewKey: pending.preparedPreviewKey, request: pending.request },
        after: { status: "cancelled" },
      });
      store.save();
      return { cancelled: true, actorId: actor.id, pendingAdvancementId };
    },
  );

  app.post<{ Params: SystemActorParams; Body: AdvanceFields }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/advance",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor, userId } = editor;
      const isSrd = actor.systemId === DND_5E_SRD_SYSTEM_ID;
      if (isSrd && !editor.privateDataVisible) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (isSrd && !opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Committing D&D advancement requires an Idempotency-Key header");
      const result = readProgressionReview(editor, request, reply, "advancement");
      if ("response" in result) return result.response;
      const reviewed = result.review ? reviewedAdvancement(store, editor, result.review, reply) : { prepared: undefined };
      if ("response" in reviewed) return reviewed.response;

      const { prepared } = reviewed;
      const options = advancementOptionsForActor(actor);
      const option = options.find((item) => item.id === (prepared?.request.optionId ?? request.body?.optionId ?? options[0]?.id));
      if (!option) return badRequest(reply, "No advancement option is available for this actor");
      const spells = prepared?.spellAdvancement;
      const planned = prepared && spells ? planAdvancementSpells(store, actor, spells, prepared.spellItems) : { changes: [] };
      if ("error" in planned) return conflict(reply, planned.error);

      const nextData = prepared ? structuredClone(prepared.proposedData) : applySystemAdvancement(actor, option.id);
      const changedAt = nextSpellRevision(actor, prepared?.spellItems ?? []);
      if (isSrd) planned.changes.push(...planHomebrewAbilities(store, actor, nextData));
      const prior = captureAdvancement(actor, planned.changes);
      actor.data = nextData;
      actor.updatedAt = changedAt;
      const changedSpellItems = writeAdvancementSpells(store, actor, planned.changes, changedAt);
      if (isSrd) store.state.pendingAdvancements = store.state.pendingAdvancements.filter((candidate) => candidate.actorId !== actor.id);
      const entry = recordAdvancement(store, prior, actor, changedSpellItems, option.name, prepared);
      const advancementRoll = prepared?.roll;
      if (result.review) spendHeldDice(store, actor.campaignId, userId, result.review.key);
      saveActorChange(dependencies, editor, {
        action: "system.actor.advance",
        after: {
          systemId: actor.systemId,
          actorId: actor.id,
          optionId: option.id,
          historyEntryId: entry.id,
          actorType: actor.type,
          ...(prepared
            ? {
                className: prepared.path.className,
                classLevel: prepared.path.nextClassLevel,
                hitPointMode: prepared.request.hitPointMode,
                ...(advancementRoll ? { hitPointRoll: advancementRoll } : {}),
                ...(prepared.request.featId ? { featId: prepared.request.featId, abilityChoices: prepared.request.abilityChoices ?? {} } : {}),
                ...(spells ? { spellAdvancement: { ...spells, itemIds: changedSpellItems.map((item) => item.id) } } : {}),
                preparedPreviewKey: request.body.preparedPreviewKey,
              }
            : {}),
        },
      });
      for (const item of changedSpellItems)
        broadcast(createEvent({ campaignId: item.campaignId, type: "item.updated", actorUserId: userId, targetId: item.id, payload: item }));
      return { advancement: option, ...(advancementRoll ? { advancementRoll } : {}), ...actorChangePayload(store, editor) };
    },
  );

  app.post<{ Params: SystemActorParams; Body: RestFields }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/rest",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor } = editor;
      const isSrd = actor.systemId === DND_5E_SRD_SYSTEM_ID;
      if (isSrd && !editor.privateDataVisible) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (isSrd && !opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Committing a D&D rest requires an Idempotency-Key header");
      const result = readProgressionReview(editor, request, reply, "rest");
      if ("response" in result) return result.response;
      const reviewed = result.review ? reviewedRest(store, editor, result.review, reply) : { prepared: undefined };
      if ("response" in reviewed) return reviewed.response;

      const preparedRest = reviewed.prepared;
      const restType = preparedRest?.request.restType ?? (request.body?.restType === "short" ? "short" : "long");
      const requestedHitDice = preparedRest?.request.hitDice ?? request.body?.hitDice;
      if (requestedHitDice !== undefined && actor.systemId !== DND_5E_SRD_SYSTEM_ID) {
        return badRequest(reply, "Explicit Hit Dice selection is only supported for the D&D 5.5e SRD system");
      }
      if (restType === "long" && requestedHitDice && requestedHitDice.length > 0) {
        return badRequest(reply, "Hit Dice can only be spent during a Short Rest");
      }
      let rest: SystemRestResult;
      try {
        if (preparedRest) {
          rest = {
            systemId: DND_5E_SRD_SYSTEM_ID,
            actorId: actor.id,
            restType,
            summary: `${actor.name} completed a ${restType} rest using ${DND_5E_SRD_VERSION}`,
            recovered: structuredClone(preparedRest.recovered),
            removedConditions: structuredClone(preparedRest.removedConditions),
            data: structuredClone(preparedRest.proposedData),
          };
        } else {
          rest = applySystemRest(actor, restType, { arcaneRecovery: request.body?.arcaneRecovery });
        }
      } catch (error) {
        if (error instanceof UnsupportedSystemCapabilityError) throw error;
        const message = error instanceof Error ? error.message : "System rest recovery is unavailable";
        return conflict(reply, editor.privateDataVisible ? message : "System rest recovery is unavailable");
      }
      const publishTracker = clearPotionMarkers(dependencies, editor.userId, [{ actor, data: rest.data }]);
      if (result.review) spendHeldDice(store, actor.campaignId, editor.userId, result.review.key);
      actor.data = rest.data;
      actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);

      dispatchRuleAction(dependencies, {
        campaignId: actor.campaignId, sourceActorId: actor.id, targetActorIds: [actor.id], eventId: actor.updatedAt,
        event: restType === "short" ? "shortRest" : "longRest", label: restType === "short" ? "Short rest" : "Long rest",
      });
      saveActorChange(dependencies, editor, {
        action: "system.actor.rest",
        after: {
          systemId: actor.systemId,
          actorId: actor.id,
          restType,
          actorType: actor.type,
          recovered: rest.recovered,
          ...(request.body?.preparedPreviewKey ? { preparedPreviewKey: request.body.preparedPreviewKey } : {}),
        },
      });
      publishTracker();
      dependencies.showMoment(restMoment(store, actor));
      return {
        rest: editor.privateDataVisible ? rest : { systemId: rest.systemId, actorId: rest.actorId, restType: rest.restType },
        ...actorChangePayload(store, editor),
      };
    },
  );
}
