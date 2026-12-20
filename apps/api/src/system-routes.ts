import { broadcastActorUpdated } from "./campaign-record-write.js";
import { isRecord, optionalJsonObjectBody, opaqueHeaderText } from "./route-input.js";
import { badRequest, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createTimestamped,
  type CampaignCompatibilityReport,
  type SystemInstallation,
  type SystemManifestIdentity,
} from "@open-tabletop/core";
import {
  SystemManifestValidationError,
  validateSystemManifest,
  type SystemManifest,
  declarativeSystemCapabilities,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply } from "fastify";
import { findRegisteredSystem, isBundledSystem, registeredSystems } from "./registries.js";
import { declarativeSystemManifestChecksum } from "./declarative-system-runtime.js";
import { assertDeclarativeSystemStateCandidate, resolvePinnedDeclarativeSystem } from "./declarative-system-state.js";
import {
  advanceDeclarativeBindingRevisions,
  installedDeclarativeIdentity,
  isDeclarativeSystem,
  sameSystemIdentity,
} from "./declarative-system-host.js";
import { systemRuntimeInfo, campaignSystemInfo, registeredSystemDetails } from "./system-details.js";
import { buildCampaignCompatibilityReport } from "./campaign-compatibility.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import type { AdminRouteDependencies } from "./admin-route-types.js";

export function registerSystemRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store, broadcast, requireCampaignPermission, requireUser } = dependencies;
  app.get("/api/v1/systems", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return registeredSystemDetails(store);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/systems", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    return registeredSystemDetails(store, campaign);
  });

  app.get<{ Params: { campaignId: string } }>(
    "/api/v1/campaigns/:campaignId/compatibility",
    async (request, reply): Promise<CampaignCompatibilityReport | FastifyReply> => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      return buildCampaignCompatibilityReport(store, campaign);
    },
  );

  app.post<{ Params: { campaignId: string; systemId: string }; Body: { expectedUpdatedAt?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/install",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const system = findRegisteredSystem(store.state, request.params.systemId);
      if (!system) return notFound(reply, "System not found");
      const revision = requireExpectedRevision(reply, {
        resourceType: "campaign",
        resourceId: campaign.id,
        currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: request.body?.expectedUpdatedAt,
        current: campaign,
        label: "Campaign",
      });
      if (revision !== true) return revision;
      if (isDeclarativeSystem(store.state, system.id)) resolvePinnedDeclarativeSystem(store.state, campaign.id, system.id);
      const previousSystemId = campaign.defaultSystemId;
      campaign.defaultSystemId = system.id;
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      store.state.auditLogs.push(
        createTimestamped("audit", {
          campaignId: campaign.id,
          actorUserId: userId,
          actorType: "user" as const,
          action: "system.activate",
          targetType: "system",
          targetId: system.id,
          before: { defaultSystemId: previousSystemId },
          after: { defaultSystemId: system.id },
        }),
      );
      store.save();
      broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
      return { system: campaignSystemInfo(store, campaign, system), campaign };
    },
  );

  app.post<{
    Params: { campaignId: string; systemId: string };
    Body: { expectedUpdatedAt?: unknown; system?: unknown; expectedBinding?: unknown };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/binding", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "System binding requires an Idempotency-Key header");
    const campaign = store.state.campaigns.find((entry) => entry.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const body = request.body;
    if (!isRecord(body) || Object.keys(body).some((key) => !["expectedUpdatedAt", "system", "expectedBinding"].includes(key)))
      return badRequest(reply, "System binding requires the displayed campaign revision and exact system identities");
    const revision = requireExpectedRevision(reply, {
      resourceType: "campaign",
      resourceId: campaign.id,
      currentUpdatedAt: campaign.updatedAt,
      expectedUpdatedAt: body.expectedUpdatedAt,
      current: campaign,
      label: "Campaign",
    });
    if (revision !== true) return revision;
    const identityShape = (value: unknown): value is SystemManifestIdentity =>
      isRecord(value) &&
      Object.keys(value).length === 3 &&
      typeof value.systemId === "string" &&
      typeof value.version === "string" &&
      typeof value.checksum === "string" &&
      /^[a-f0-9]{64}$/.test(value.checksum);
    if (!identityShape(body.system) || (body.expectedBinding !== null && !identityShape(body.expectedBinding)))
      return badRequest(reply, "System identities require systemId, version and checksum; an unbound campaign uses expectedBinding: null");
    if (body.system.systemId !== request.params.systemId) return badRequest(reply, "System identity must match the route");
    const previous = campaign.systemBindings?.find((entry) => entry.systemId === request.params.systemId);
    if (!sameSystemIdentity(previous, body.expectedBinding))
      return conflict(reply, "The campaign system binding changed; reload before selecting a version");
    const requestedSystem = body.system;
    const installation = store.state.systemInstallations.find(
      (entry) => entry.manifest.id === requestedSystem.systemId && entry.manifest.version === requestedSystem.version,
    );
    if (!installation || installation.manifest.definition?.kind !== "declarative-v1")
      return notFound(reply, "Exact executable system version is not installed");
    const identity = installedDeclarativeIdentity(installation);
    if (!sameSystemIdentity(identity, body.system)) return conflict(reply, "The requested system checksum does not match the installed definition");
    if (sameSystemIdentity(previous, identity)) return { campaign, binding: identity };
    const candidate = structuredClone(store.state);
    const changedCampaign = candidate.campaigns.find((entry) => entry.id === campaign.id)!;
    changedCampaign.systemBindings = [...(changedCampaign.systemBindings ?? []).filter((entry) => entry.systemId !== identity.systemId), identity];
    advanceDeclarativeBindingRevisions(candidate, changedCampaign, identity.systemId, nextRevisionTimestamp);
    assertDeclarativeSystemStateCandidate(store.state, candidate);
    store.replace(candidate, { flush: false });
    const updatedCampaign = store.state.campaigns.find((entry) => entry.id === campaign.id)!;
    appendServerAuditLog(store, userId, {
      campaignId: campaign.id,
      action: "system.binding.update",
      targetType: "system",
      targetId: identity.systemId,
      before: { binding: previous ?? null },
      after: { binding: identity },
    });
    store.save();
    broadcast(
      createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: updatedCampaign }),
    );
    for (const actor of store.state.actors)
      if (actor.campaignId === campaign.id && actor.systemId === identity.systemId) broadcastActorUpdated(broadcast, actor);
    for (const item of store.state.items)
      if (item.campaignId === campaign.id && item.systemId === identity.systemId)
        broadcast(createEvent({ campaignId: campaign.id, type: "item.updated", actorUserId: userId, targetId: item.id, payload: item }));
    return { campaign: updatedCampaign, binding: identity };
  });
}

type InstallationAccess = Pick<AuthenticatedCampaignRoutes, "store" | "requireCampaignPermission"> &
  Pick<AdminRouteDependencies, "requireServerAdmin">;

export function registerSystemInstallRoutes(app: FastifyInstance, dependencies: InstallationAccess) {
  const { store, requireServerAdmin, requireCampaignPermission } = dependencies;
  app.post<{ Body: { campaignId?: unknown; manifest?: unknown } }>("/api/v1/systems/install", async (request, reply) => {
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "System installation body must be a JSON object");
    if (typeof body.campaignId !== "string" || !body.campaignId.trim())
      return badRequest(reply, "System installation requires an explicit campaignId");
    const campaignId = body.campaignId.trim();
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "System installation requires an Idempotency-Key header");
    if (!isRecord(body.manifest)) return badRequest(reply, "System installation requires a manifest object");
    const manifest = structuredClone(body.manifest) as unknown as SystemManifest;
    try {
      validateSystemManifest(manifest);
    } catch (error) {
      if (error instanceof SystemManifestValidationError) {
        return reply.code(400).send({ error: "invalid_system_manifest", message: "System manifest validation failed", issues: error.issues });
      }
      throw error;
    }
    const executable = manifest.definition?.kind === "declarative-v1";
    const supportedCapabilities = executable ? declarativeSystemCapabilities(manifest) : ["data-model"];
    const unsupportedCapabilities = manifest.capabilities.filter((capability) => !supportedCapabilities.includes(capability));
    if (unsupportedCapabilities.length) {
      return reply
        .code(422)
        .send({
          error: "unsupported_system_capabilities",
          systemId: manifest.id,
          capabilities: unsupportedCapabilities,
          message: "This server can register external systems as data models, but it cannot execute untrusted system runtime capabilities",
        });
    }
    const systems = registeredSystems(store.state);
    const idConflict = systems.find((system) => system.id === manifest.id);
    const installedVersion = store.state.systemInstallations.find(
      (entry) => entry.manifest.id === manifest.id && entry.manifest.version === manifest.version,
    );
    if (installedVersion || (idConflict && (!executable || idConflict.definition?.kind !== "declarative-v1" || isBundledSystem(manifest.id))))
      return conflict(
        reply,
        `System id and version are already installed or reserved: ${manifest.id}@${installedVersion?.manifest.version ?? idConflict?.version}`,
      );
    const nameConflict = systems.find(
      (system) => system.id !== manifest.id && system.name.toLocaleLowerCase() === manifest.name.toLocaleLowerCase(),
    );
    if (nameConflict) return conflict(reply, `System name conflicts with installed system ${nameConflict.id}`);
    const requestedPaths = new Set([manifest.entrypoints.client, manifest.entrypoints.server].filter((value): value is string => Boolean(value)));
    const pathConflict = systems.find((system) =>
      [system.entrypoints.client, system.entrypoints.server].some((path) => path && requestedPaths.has(path)),
    );
    if (pathConflict) return conflict(reply, `System entrypoint conflicts with installed system ${pathConflict.id}`);
    const checksum = executable ? declarativeSystemManifestChecksum(manifest) : undefined;
    const installation = createTimestamped("sysinst", {
      manifest,
      ...(checksum ? { checksum } : {}),
      installedByUserId: adminUserId,
      authorizedByCampaignId: campaignId,
      source: "api" as const,
    }) satisfies SystemInstallation;
    store.state.systemInstallations.push(installation);
    store.state.auditLogs.push(
      createTimestamped("audit", {
        campaignId,
        actorUserId: adminUserId,
        actorType: "user" as const,
        action: "system.install",
        targetType: "system",
        targetId: manifest.id,
        after: { installationId: installation.id, manifest },
      }),
    );
    store.save();
    return systemRuntimeInfo(store, manifest);
  });
}
