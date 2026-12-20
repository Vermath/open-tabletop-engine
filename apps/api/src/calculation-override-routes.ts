import { actorItems, canCampaign, canReadActorPrivateData } from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { findSystemActor } from "./system-actor-access.js";
import type { SystemActorParams } from "./system-actor-changes.js";
import { badRequest, notFound, conflict, forbidden } from "./route-errors.js";
import { createId, type Actor, type ActorCalculationExplanation, type CalculationOverride } from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  DND_5E_SRD_SYSTEM_ID,
  applyDnd5eSrdCalculationOverridesToExplanation,
  buildDnd5eSrdCalculationOverrideContext,
  dnd5eSrdCalculationExplanation,
  dnd5eSrdCalculationOverrideTarget,
  dnd5eSrdCalculationOverrideValueIsValid,
  dnd5eSrdSafeOverrideFormula,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

export interface CalculationOverrideCreateBody {
  fieldId?: unknown;
  source?: unknown;
  effectiveValue?: unknown;
  reason?: unknown;
  expectedActorUpdatedAt?: unknown;
}

export interface CalculationOverrideClearBody {
  reason?: unknown;
  expectedUpdatedAt?: unknown;
  expectedActorUpdatedAt?: unknown;
}

function boundedText(value: unknown, maxLength: number): string | undefined {
  const normalized = normalizeNonEmptyString(value);
  return normalized && normalized.length <= maxLength ? normalized : undefined;
}

function overrideValue(value: unknown): number | string | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  return boundedText(value, 500);
}

function requireExactRevision(
  reply: FastifyReply,
  input: {
    resourceType: "actor" | "calculation_override";
    resourceId: string;
    currentUpdatedAt: string;
    expectedUpdatedAt: unknown;
    current: unknown;
    label: string;
  },
): true | FastifyReply {
  if (typeof input.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) {
    return badRequest(reply, `${input.label} expectedUpdatedAt must be a valid date-time`);
  }
  if (input.expectedUpdatedAt === input.currentUpdatedAt) return true;
  return reply.code(409).send({
    error: "stale_write",
    code: "stale_write",
    message: `${input.label} changed after it was loaded. Review the current revision and retry.`,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    expectedUpdatedAt: input.expectedUpdatedAt,
    currentUpdatedAt: input.currentUpdatedAt,
    current: input.current,
  });
}

type CalculationTarget = Pick<CalculationOverride, "actorId" | "campaignId">;

function calculationActor(store: StateStore, { actorId, campaignId }: CalculationTarget) {
  return store.state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
}

/** An ownership transfer or a changed sheet share need not change campaign membership. */
export function calculationOverrideReplayAllowed(store: StateStore, request: FastifyRequest, userId: string): boolean {
  const path = request.routeOptions.url;
  if (path !== "/api/v1/campaigns/:campaignId/actors/:actorId/calculation-overrides" && path !== "/api/v1/calculation-overrides/:overrideId/clear")
    return true;
  const params = request.params;
  if (!isRecord(params)) return false;
  let target: CalculationTarget | undefined;
  if (path.endsWith("/clear")) {
    target = store.state.calculationOverrides.find((candidate) => candidate.id === params.overrideId);
  } else if (typeof params.actorId === "string" && typeof params.campaignId === "string") {
    target = { actorId: params.actorId, campaignId: params.campaignId };
  }
  const actor = target && calculationActor(store, target);
  return Boolean(
    actor && canCampaign(store, userId, actor.campaignId, "actor.update") && canReadActorPrivateData(store, userId, actor.campaignId, actor),
  );
}

function rawExplanation(store: StateStore, actor: Actor): ActorCalculationExplanation {
  return dnd5eSrdCalculationExplanation(actor, actorItems(store, actor));
}

function actorOverrides(store: StateStore, actor: Actor) {
  return store.state.calculationOverrides.filter((override) => override.actorId === actor.id && override.campaignId === actor.campaignId);
}

function applyCalculationOverrides(
  explanation: ActorCalculationExplanation,
  overrides: readonly CalculationOverride[],
): ActorCalculationExplanation {
  return applyDnd5eSrdCalculationOverridesToExplanation(explanation, buildDnd5eSrdCalculationOverrideContext(explanation, overrides));
}

export function registerCalculationOverrideRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes): void {
  const { store, broadcast, requireCampaignPermission, requireUser } = dependencies;

  app.get<{ Params: SystemActorParams }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/calculation-explanation",
    async (request, reply): Promise<ActorCalculationExplanation | FastifyReply> => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
      if (!actor) return notFound(reply, "System actor not found");
      if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (actor.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Calculation explanations are currently available only for the D&D 5.5e SRD system");
      return applyCalculationOverrides(rawExplanation(store, actor), actorOverrides(store, actor));
    },
  );

  app.get<{ Params: { campaignId: string; actorId: string } }>(
    "/api/v1/campaigns/:campaignId/actors/:actorId/calculation-overrides",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const actor = calculationActor(store, request.params);
      if (!actor) return notFound(reply, "Actor not found");
      if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      return actorOverrides(store, actor).sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    },
  );

  app.post<{ Params: { campaignId: string; actorId: string }; Body: CalculationOverrideCreateBody }>(
    "/api/v1/campaigns/:campaignId/actors/:actorId/calculation-overrides",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.update");
      if (allowed !== true) return allowed;
      if (!normalizeNonEmptyString(opaqueHeaderText(request.headers["idempotency-key"])))
        return badRequest(reply, "Calculation override creation requires an Idempotency-Key header");
      const actor = calculationActor(store, request.params);
      if (!actor) return notFound(reply, "Actor not found");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (actor.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Calculation overrides are currently available only for the D&D 5.5e SRD system");
      const actorRevision = requireExactRevision(reply, {
        resourceType: "actor",
        resourceId: actor.id,
        currentUpdatedAt: actor.updatedAt,
        expectedUpdatedAt: request.body?.expectedActorUpdatedAt,
        current: actor,
        label: "Actor",
      });
      if (actorRevision !== true) return actorRevision;
      const fieldId = boundedText(request.body?.fieldId, 200);
      if (!fieldId) return badRequest(reply, "Calculation override fieldId must be 1-200 characters");
      if (request.body?.source !== "gm_manual" && request.body?.source !== "house_rule")
        return badRequest(reply, "Human calculation overrides must use source gm_manual or house_rule");
      const effectiveValue = overrideValue(request.body?.effectiveValue);
      if (effectiveValue === undefined)
        return badRequest(reply, "Calculation override effectiveValue must be a finite number or a non-empty string up to 500 characters");
      const reason = boundedText(request.body?.reason, 500);
      if (!reason) return badRequest(reply, "Calculation override reason must be 1-500 characters");
      const explanation = rawExplanation(store, actor);
      const field = explanation.fields.find((candidate) => candidate.id === fieldId);
      if (!field) return badRequest(reply, "Calculation override fieldId must reference a current calculation explanation field");
      const target = dnd5eSrdCalculationOverrideTarget(field.id);
      if (!target) return badRequest(reply, "This calculation field is annotation-only and cannot override authoritative state");
      if (!dnd5eSrdCalculationOverrideValueIsValid(field.id, effectiveValue))
        return badRequest(
          reply,
          target.kind === "number"
            ? "This calculation override requires a finite numeric effectiveValue"
            : "This calculation override requires a safe numeric dice formula",
        );
      if (target.kind === "formula") {
        try {
          rollFormula(dnd5eSrdSafeOverrideFormula(effectiveValue)!);
        } catch {
          return badRequest(reply, "Calculation override formula is not supported by the authoritative dice engine");
        }
      }
      const active = store.state.calculationOverrides.find(
        (candidate) => candidate.actorId === actor.id && candidate.fieldId === field.id && !candidate.clearedAt,
      );
      if (active) return conflict(reply, "This calculation field already has an active override; clear it before creating another");
      const changedAt = nextRevisionTimestamp(actor.updatedAt);
      const override: CalculationOverride = {
        id: createId("calc_override"),
        campaignId: actor.campaignId,
        actorId: actor.id,
        systemId: actor.systemId,
        rulesVersion: explanation.rulesVersion,
        fieldId: field.id,
        source: request.body.source,
        baseValue: field.result,
        effectiveValue,
        reason,
        createdByUserId: userId,
        createdAt: changedAt,
        updatedAt: changedAt,
      };
      store.state.calculationOverrides.push(override);
      actor.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "calculation.override.create",
        targetType: "calculation_override",
        targetId: override.id,
        after: override,
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      return reply.code(201).send(override);
    },
  );

  app.post<{ Params: { overrideId: string }; Body: CalculationOverrideClearBody }>(
    "/api/v1/calculation-overrides/:overrideId/clear",
    async (request, reply) => {
      const override = store.state.calculationOverrides.find((candidate) => candidate.id === request.params.overrideId);
      if (!override) return notFound(reply, "Calculation override not found");
      const allowed = requireCampaignPermission(store, reply, request.headers, override.campaignId, "actor.update");
      if (allowed !== true) return allowed;
      if (!normalizeNonEmptyString(opaqueHeaderText(request.headers["idempotency-key"])))
        return badRequest(reply, "Clearing a calculation override requires an Idempotency-Key header");
      const actor = calculationActor(store, override);
      if (!actor) return notFound(reply, "Calculation override actor not found");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      const overrideRevision = requireExactRevision(reply, {
        resourceType: "calculation_override",
        resourceId: override.id,
        currentUpdatedAt: override.updatedAt,
        expectedUpdatedAt: request.body?.expectedUpdatedAt,
        current: override,
        label: "Calculation override",
      });
      if (overrideRevision !== true) return overrideRevision;
      const actorRevision = requireExactRevision(reply, {
        resourceType: "actor",
        resourceId: actor.id,
        currentUpdatedAt: actor.updatedAt,
        expectedUpdatedAt: request.body?.expectedActorUpdatedAt,
        current: actor,
        label: "Actor",
      });
      if (actorRevision !== true) return actorRevision;
      if (override.clearedAt) return conflict(reply, "Calculation override is already cleared");
      const reason = boundedText(request.body?.reason, 500);
      if (!reason) return badRequest(reply, "Calculation override clear reason must be 1-500 characters");
      const before = structuredClone(override);
      const changedAt = nextRevisionTimestamp(override.updatedAt > actor.updatedAt ? override.updatedAt : actor.updatedAt);
      override.clearedAt = changedAt;
      override.clearedByUserId = userId;
      override.clearReason = reason;
      override.updatedAt = changedAt;
      actor.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "calculation.override.clear",
        targetType: "calculation_override",
        targetId: override.id,
        before,
        after: override,
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      return override;
    },
  );
}
