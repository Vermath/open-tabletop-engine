import {
  cloneCompendiumProvenance,
  isDndCustomContentItem,
  dndCustomContentPayload,
  dndCustomContentAuditSummary,
  campaignCompendiumEntries,
  filteredCampaignCompendiumEntries,
  compendiumProvenanceSummary,
} from "./campaign-compendium.js";
import { canCampaign, itemAudienceChange } from "./campaign-record-access.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import { normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { badRequest, notFound } from "./route-errors.js";
import { advanceCampaignAggregateRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { dnd5eSrdMonsterCatalog, DND_5E_SRD_SYSTEM_ID, buildDndCustomContent, type DndCustomContentDraft } from "@open-tabletop/system-sdk";
import { createId, type Item } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { findRegisteredSystem } from "./registries.js";
import { requireContentEditor, createContentItem } from "./dnd-content-items.js";
import { editedStamp, markRemoved } from "./rulebook-stamp.js";
import type { StateStore } from "./store.js";
import type { AuthenticatedCampaignRoutes, ContentRouteDependencies } from "./campaign-route-types.js";

type CustomDraft = Omit<DndCustomContentDraft, "id">;

export function registerCompendiumRoutes(
  app: FastifyInstance,
  dependencies: Pick<ContentRouteDependencies, "store" | "requireCampaignPermission" | "currentUserId">,
) {
  const { store, requireCampaignPermission, currentUserId } = dependencies;
  app.get<{
    Params: { campaignId: string; systemId: string };
    Querystring: { q?: string; type?: string; types?: string; includeMonsters?: boolean };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/compendium", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    const userId = currentUserId(store, request.headers);
    const catalog = campaignCompendiumEntries(
      store,
      request.params.campaignId,
      system.id,
      Boolean(userId && canCampaign(store, userId, request.params.campaignId, "campaign.update")),
    );
    if (request.query.includeMonsters === true && system.id === DND_5E_SRD_SYSTEM_ID) {
      catalog.push(...dnd5eSrdMonsterCatalog());
      catalog.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
    }
    const { entries, filters } = filteredCampaignCompendiumEntries(catalog, request.query);
    return { systemId: system.id, entries, provenanceSummary: compendiumProvenanceSummary(catalog, entries), filters };
  });

  app.post<{ Params: { campaignId: string }; Body: CustomDraft }>(
    "/api/v1/campaigns/:campaignId/dnd/custom-content/preview",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const result = buildDndCustomContent({ ...request.body, id: "custom-content-preview" });
      if (!result.ok) return reply.code(422).send({ error: "custom_content_invalid", issues: result.errors, warnings: result.warnings });
      return { preview: true as const, entry: result.entry, warnings: result.warnings };
    },
  );

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dnd/custom-content", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return store.state.items
      .filter((item) => isDndCustomContentItem(item, request.params.campaignId))
      .map((item) => dndCustomContentPayload(item))
      .sort((left, right) => left.item.name.localeCompare(right.item.name) || left.item.id.localeCompare(right.item.id));
  });
}

function reviewedCustomItem(
  store: StateStore,
  reply: FastifyReply,
  { campaignId, itemId }: { campaignId: string; itemId: string },
  revision: unknown,
  action: "edit" | "delete",
): { item: Item; index: number } | { response: FastifyReply } {
  const index = store.state.items.findIndex((item) => item.id === itemId && isDndCustomContentItem(item, campaignId));
  const item = store.state.items[index];
  if (!item) return { response: notFound(reply, "Custom content not found") };
  if (action === "edit" && item.data.monsterVariant) {
    return { response: badRequest(reply, "Monster variants are immutable snapshots; create a new variant from this campaign monster instead") };
  }
  const expectedUpdatedAt = normalizeNonEmptyString(revision);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    return { response: badRequest(reply, "expectedUpdatedAt must be a valid custom content date-time") };
  }
  if (expectedUpdatedAt === item.updatedAt) return { item, index };
  const message =
    action === "edit"
      ? "Custom content changed after this edit was reviewed. Refresh and retry."
      : "Custom content changed before deletion. Refresh and retry.";
  return {
    response: reply.code(409).send({
      error: "conflict",
      code: "stale_write",
      message,
      resourceType: "item",
      resourceId: item.id,
      expectedUpdatedAt,
      currentUpdatedAt: item.updatedAt,
      current: dndCustomContentPayload(item),
    }),
  };
}

export function registerCustomContentRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store } = dependencies;
  app.post<{ Params: { campaignId: string }; Body: CustomDraft & { expectedUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dnd/custom-content",
    async (request, reply) => {
      const userId = requireContentEditor(dependencies, request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Creating custom content requires an Idempotency-Key header");
      const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const expectedUpdatedAt = normalizeNonEmptyString(request.body?.expectedUpdatedAt);
      if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt)))
        return badRequest(reply, "expectedUpdatedAt must be a valid campaign date-time");
      if (expectedUpdatedAt !== campaign.updatedAt) {
        return reply.code(409).send({
          error: "conflict",
          code: "stale_write",
          message: "Campaign content changed after this custom content was reviewed. Refresh and retry.",
          resourceType: "campaign",
          resourceId: campaign.id,
          expectedUpdatedAt,
          currentUpdatedAt: campaign.updatedAt,
        });
      }
      const result = buildDndCustomContent({ ...request.body, id: createId("custom") });
      if (!result.ok) return reply.code(422).send({ error: "custom_content_invalid", issues: result.errors, warnings: result.warnings });
      const item = createContentItem(store, campaign, {
        type: result.entry.type,
        name: result.entry.name,
        data: { ...cloneRecord(result.entry.data), compendiumProvenance: cloneCompendiumProvenance(result.entry.provenance) },
      });
      saveCampaignRecord(dependencies, userId, item, {
        action: "dnd.customContent.create",
        targetType: "item",
        event: "item.created",
        after: {
          kind: item.type,
          name: item.name,
          contentVersion: result.entry.provenance.contentVersion,
          sourceName: result.entry.provenance.sourceName,
        },
      });
      return reply.code(201).send({ ...dndCustomContentPayload(item), warnings: result.warnings, campaignUpdatedAt: campaign.updatedAt });
    },
  );

  app.patch<{ Params: { campaignId: string; itemId: string }; Body: CustomDraft & { expectedUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dnd/custom-content/:itemId",
    async (request, reply) => {
      const userId = requireContentEditor(dependencies, request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Updating custom content requires an Idempotency-Key header");
      const reviewed = reviewedCustomItem(store, reply, request.params, request.body?.expectedUpdatedAt, "edit");
      if ("response" in reviewed) return reviewed.response;
      const { item } = reviewed;
      const result = buildDndCustomContent({ ...request.body, id: `campaign-item:${item.id}` });
      if (!result.ok) return reply.code(422).send({ error: "custom_content_invalid", issues: result.errors, warnings: result.warnings });
      const before = dndCustomContentAuditSummary(item);
      const changedAt = nextRevisionTimestamp(item.updatedAt);
      item.type = result.entry.type;
      item.name = result.entry.name;
      item.data = { ...cloneRecord(result.entry.data), compendiumProvenance: cloneCompendiumProvenance(result.entry.provenance), ...editedStamp(item) };
      item.updatedAt = changedAt;
      const campaign = advanceCampaignAggregateRevision(store, item.campaignId);
      saveCampaignRecord(dependencies, userId, item, {
        action: "dnd.customContent.update",
        targetType: "item",
        event: "item.updated",
        before,
        after: dndCustomContentAuditSummary(item),
      });
      return { ...dndCustomContentPayload(item), warnings: result.warnings, campaignUpdatedAt: campaign?.updatedAt };
    },
  );

  app.delete<{
    Params: { campaignId: string; itemId: string };
    Body: { expectedUpdatedAt?: unknown };
    Querystring: { expectedUpdatedAt?: unknown };
  }>("/api/v1/campaigns/:campaignId/dnd/custom-content/:itemId", async (request, reply) => {
    const userId = requireContentEditor(dependencies, request, reply);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"]))
      return badRequest(reply, "Deleting custom content requires an Idempotency-Key header");
    const reviewed = reviewedCustomItem(store, reply, request.params, request.body?.expectedUpdatedAt ?? request.query.expectedUpdatedAt, "delete");
    if ("response" in reviewed) return reviewed.response;
    const { item, index } = reviewed;
    if (markRemoved(item)) item.updatedAt = nextRevisionTimestamp(item.updatedAt);
    else store.state.items.splice(index, 1);
    const campaign = advanceCampaignAggregateRevision(store, item.campaignId);
    saveCampaignRecord(dependencies, userId, item, {
      action: "dnd.customContent.delete",
      targetType: "item",
      event: "item.deleted",
      ...itemAudienceChange(store, item),
      before: dndCustomContentAuditSummary(item),
      after: { deleted: true },
    });
    return { deleted: true as const, itemId: item.id, campaignUpdatedAt: campaign?.updatedAt };
  });
}
