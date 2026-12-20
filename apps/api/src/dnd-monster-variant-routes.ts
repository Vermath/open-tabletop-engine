import { createId, type Campaign, type Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  buildDndMonsterVariant,
  dnd5eMonsterContentDataFromStatBlock,
  dnd5eSrdCompendiumProvenance,
  dnd5eSrdEncounterThreat,
  dnd5eSrdEncounterThreats,
  validateDndMonsterTemplateOverrides,
  type EncounterThreat,
  type DndMonsterBase,
  type DndMonsterTemplateDraft,
  type DndMonsterTemplateRecord,
  type DndMonsterVariantDraft,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply } from "fastify";
import { dndCustomContentPayload, isDndCustomContentItem } from "./campaign-compendium.js";
import { itemAudienceChange } from "./campaign-record-access.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { createContentItem, requireContentEditor } from "./dnd-content-items.js";
import { advanceCampaignAggregateRevision, staleWriteConflict } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, notFound } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import type { StateStore } from "./store.js";

export const DND_MONSTER_TEMPLATE_ITEM_TYPE = "dnd-monster-template";

function reviewedCampaign(
  store: StateStore,
  reply: FastifyReply,
  campaignId: string,
  revision: unknown,
): { campaign: Campaign } | { response: FastifyReply } {
  const campaign = store.state.campaigns.find((entry) => entry.id === campaignId);
  if (!campaign) return { response: notFound(reply, "Campaign not found") };
  const expectedUpdatedAt = normalizeNonEmptyString(revision);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    return { response: badRequest(reply, "expectedCampaignUpdatedAt must be a valid campaign date-time") };
  }
  if (expectedUpdatedAt === campaign.updatedAt) return { campaign };
  return {
    response: staleWriteConflict(reply, {
      resourceType: "campaign",
      resourceId: campaign.id,
      expectedUpdatedAt,
      currentUpdatedAt: campaign.updatedAt,
      current: { id: campaign.id, updatedAt: campaign.updatedAt },
    }),
  };
}

function reviewedTemplate(
  store: StateStore,
  reply: FastifyReply,
  { campaignId, templateId }: { campaignId: string; templateId: string },
  revision: unknown,
): { item: Item; index: number } | { response: FastifyReply } {
  const index = store.state.items.findIndex((item) => item.id === templateId && isDndMonsterTemplateItem(item, campaignId));
  const item = store.state.items[index];
  if (!item) return { response: notFound(reply, "Monster template not found") };
  const expectedUpdatedAt = normalizeNonEmptyString(revision);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    return { response: badRequest(reply, "expectedUpdatedAt must be a valid monster template date-time") };
  }
  if (expectedUpdatedAt === item.updatedAt) return { item, index };
  return {
    response: staleWriteConflict(reply, {
      resourceType: "item",
      resourceId: item.id,
      expectedUpdatedAt,
      currentUpdatedAt: item.updatedAt,
      current: dndMonsterTemplatePayload(item),
    }),
  };
}

export function registerDndMonsterVariantRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes): void {
  const { store, requireCampaignPermission } = dependencies;

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dnd/monster-templates", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return store.state.items
      .filter((item) => isDndMonsterTemplateItem(item, request.params.campaignId))
      .map(dndMonsterTemplatePayload)
      .sort((left, right) => left.template.name.localeCompare(right.template.name) || left.template.id.localeCompare(right.template.id));
  });

  app.post<{ Params: { campaignId: string }; Body: DndMonsterTemplateDraft }>(
    "/api/v1/campaigns/:campaignId/dnd/monster-templates/preview",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const validated = validateDndMonsterTemplateDraft(request.body);
      if (!validated.ok) return reply.code(422).send({ error: "monster_template_invalid", issues: validated.errors, warnings: validated.warnings });
      return {
        preview: true as const,
        template: { id: "monster-template-preview", version: "preview", ...validated.template },
        warnings: validated.warnings,
      };
    },
  );

  app.post<{ Params: { campaignId: string }; Body: DndMonsterTemplateDraft & { expectedCampaignUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dnd/monster-templates",
    async (request, reply) => {
      const userId = requireContentEditor(dependencies, request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Creating a monster template requires an Idempotency-Key header");
      const expectedUpdatedAt = request.body?.expectedCampaignUpdatedAt;
      const reviewed = reviewedCampaign(store, reply, request.params.campaignId, expectedUpdatedAt);
      if ("response" in reviewed) return reviewed.response;
      const { campaign } = reviewed;
      const validated = validateDndMonsterTemplateDraft(request.body);
      if (!validated.ok) return reply.code(422).send({ error: "monster_template_invalid", issues: validated.errors, warnings: validated.warnings });
      const item = createContentItem(store, campaign, {
        type: DND_MONSTER_TEMPLATE_ITEM_TYPE,
        name: validated.template.name,
        data: templateData(validated.template),
      });
      saveCampaignRecord(dependencies, userId, item, {
        action: "dnd.monsterTemplate.create",
        targetType: "item",
        event: "item.created",
        after: dndMonsterTemplateAuditSummary(item),
      });
      return reply.code(201).send({ ...dndMonsterTemplatePayload(item), warnings: validated.warnings, campaignUpdatedAt: campaign.updatedAt });
    },
  );

  app.patch<{ Params: { campaignId: string; templateId: string }; Body: DndMonsterTemplateDraft & { expectedUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dnd/monster-templates/:templateId",
    async (request, reply) => {
      const userId = requireContentEditor(dependencies, request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Updating a monster template requires an Idempotency-Key header");
      const reviewed = reviewedTemplate(store, reply, request.params, request.body?.expectedUpdatedAt);
      if ("response" in reviewed) return reviewed.response;
      const { item } = reviewed;
      const validated = validateDndMonsterTemplateDraft(request.body);
      if (!validated.ok) return reply.code(422).send({ error: "monster_template_invalid", issues: validated.errors, warnings: validated.warnings });
      const before = dndMonsterTemplateAuditSummary(item);
      item.name = validated.template.name;
      item.data = templateData(validated.template);
      item.updatedAt = nextRevisionTimestamp(item.updatedAt);
      const campaign = advanceCampaignAggregateRevision(store, item.campaignId);
      saveCampaignRecord(dependencies, userId, item, {
        action: "dnd.monsterTemplate.update",
        targetType: "item",
        event: "item.updated",
        before,
        after: dndMonsterTemplateAuditSummary(item),
      });
      return { ...dndMonsterTemplatePayload(item), warnings: validated.warnings, campaignUpdatedAt: campaign?.updatedAt };
    },
  );

  app.delete<{
    Params: { campaignId: string; templateId: string };
    Body: { expectedUpdatedAt?: unknown };
    Querystring: { expectedUpdatedAt?: unknown };
  }>("/api/v1/campaigns/:campaignId/dnd/monster-templates/:templateId", async (request, reply) => {
    const userId = requireContentEditor(dependencies, request, reply);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"]))
      return badRequest(reply, "Deleting a monster template requires an Idempotency-Key header");
    const reviewed = reviewedTemplate(store, reply, request.params, request.body?.expectedUpdatedAt ?? request.query.expectedUpdatedAt);
    if ("response" in reviewed) return reviewed.response;
    const { item, index } = reviewed;
    store.state.items.splice(index, 1);
    const campaign = advanceCampaignAggregateRevision(store, item.campaignId);
    saveCampaignRecord(dependencies, userId, item, {
      action: "dnd.monsterTemplate.delete",
      targetType: "item",
      event: "item.deleted",
      ...itemAudienceChange(store, item),
      before: dndMonsterTemplateAuditSummary(item),
      after: { deleted: true },
    });
    return { deleted: true as const, templateId: item.id, campaignUpdatedAt: campaign?.updatedAt };
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dnd/monster-bases", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return dndMonsterVariantBases(store, request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string }; Body: DndMonsterVariantDraft }>(
    "/api/v1/campaigns/:campaignId/dnd/monster-variants/preview",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      const resolved = resolveDndMonsterVariantInputs(store, request.params.campaignId, request.body);
      if (!resolved.ok) return resolutionError(reply, resolved);
      const result = buildDndMonsterVariant({
        id: "monster-variant-preview",
        draft: request.body,
        base: resolved.base,
        template: resolved.template,
      });
      if (!result.ok) return reply.code(422).send({ error: "monster_variant_invalid", issues: result.errors, warnings: result.warnings });
      return { preview: true as const, entry: result.entry, variant: result.metadata, diff: result.diff, warnings: result.warnings };
    },
  );

  app.post<{ Params: { campaignId: string }; Body: DndMonsterVariantDraft & { expectedCampaignUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dnd/monster-variants",
    async (request, reply) => {
      const userId = requireContentEditor(dependencies, request, reply);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Creating a monster variant requires an Idempotency-Key header");
      const expectedUpdatedAt = request.body?.expectedCampaignUpdatedAt;
      const reviewed = reviewedCampaign(store, reply, request.params.campaignId, expectedUpdatedAt);
      if ("response" in reviewed) return reviewed.response;
      const { campaign } = reviewed;
      const resolved = resolveDndMonsterVariantInputs(store, request.params.campaignId, request.body);
      if (!resolved.ok) return resolutionError(reply, resolved);
      const result = buildDndMonsterVariant({ id: createId("custom"), draft: request.body, base: resolved.base, template: resolved.template });
      if (!result.ok) return reply.code(422).send({ error: "monster_variant_invalid", issues: result.errors, warnings: result.warnings });
      const item = createContentItem(store, campaign, {
        type: "monster",
        name: result.entry.name,
        data: { ...structuredClone(result.entry.data), compendiumProvenance: structuredClone(result.entry.provenance) },
      });
      saveCampaignRecord(dependencies, userId, item, {
        action: "dnd.monsterVariant.create",
        targetType: "item",
        event: "item.created",
        after: {
          name: item.name,
          base: result.metadata.base,
          template: result.metadata.template,
          overrides: result.metadata.overrides,
          diff: result.diff,
        },
      });
      return reply
        .code(201)
        .send({
          ...dndCustomContentPayload(item),
          variant: result.metadata,
          diff: result.diff,
          warnings: result.warnings,
          campaignUpdatedAt: campaign.updatedAt,
        });
    },
  );
}

export function isDndMonsterTemplateItem(item: Item, campaignId: string): boolean {
  return (
    item.campaignId === campaignId &&
    item.systemId === DND_5E_SRD_SYSTEM_ID &&
    item.actorId === undefined &&
    item.type === DND_MONSTER_TEMPLATE_ITEM_TYPE &&
    item.data.dndMonsterTemplate === true &&
    item.data.schemaVersion === "1.0.0" &&
    isRecord(item.data.overrides)
  );
}

function templateData(template: DndMonsterTemplateDraft): Record<string, unknown> {
  return { dndMonsterTemplate: true, schemaVersion: "1.0.0", description: template.description, overrides: structuredClone(template.overrides) };
}

function dndMonsterTemplatePayload(item: Item) {
  return {
    item: { ...item, data: structuredClone(item.data) },
    template: {
      id: item.id,
      version: item.updatedAt,
      name: item.name,
      description: normalizeNonEmptyString(item.data.description) ?? "Campaign monster override template.",
      overrides: structuredClone(item.data.overrides) as DndMonsterTemplateRecord["overrides"],
    } satisfies DndMonsterTemplateRecord,
  };
}

function dndMonsterTemplateAuditSummary(item: Item): Record<string, unknown> {
  return {
    name: item.name,
    updatedAt: item.updatedAt,
    description: normalizeNonEmptyString(item.data.description),
    overrideFields: Object.keys(isRecord(item.data.overrides) ? item.data.overrides : {}).sort(),
  };
}

function validateDndMonsterTemplateDraft(value: unknown) {
  const input = isRecord(value) ? value : {};
  const errors: Array<{ path: string; code: string; message: string }> = [];
  const name = normalizeNonEmptyString(input.name);
  const description = normalizeNonEmptyString(input.description);
  if (!name) errors.push({ path: "name", code: "required", message: "Template name is required." });
  else if (name.length > 120) errors.push({ path: "name", code: "too_long", message: "Template name must be 120 characters or fewer." });
  if (!description) errors.push({ path: "description", code: "required", message: "Template description is required." });
  else if (description.length > 600)
    errors.push({ path: "description", code: "too_long", message: "Template description must be 600 characters or fewer." });
  const overrideResult = validateDndMonsterTemplateOverrides(input.overrides);
  if (!overrideResult.ok) errors.push(...overrideResult.errors);
  if (errors.length > 0 || !name || !description || !overrideResult.ok) return { ok: false as const, errors, warnings: overrideResult.warnings };
  return {
    ok: true as const,
    template: { name, description, overrides: overrideResult.overrides } satisfies DndMonsterTemplateDraft,
    warnings: overrideResult.warnings,
  };
}

function bundledMonsterBase(threat: EncounterThreat): DndMonsterBase | undefined {
  if (!threat.data) return undefined;
  const provenance = dnd5eSrdCompendiumProvenance();
  return {
    kind: "bundled",
    id: threat.id,
    version: provenance.contentVersion,
    name: threat.name,
    provenance,
    data: dnd5eMonsterContentDataFromStatBlock(threat.data),
  };
}

function campaignMonsterBase(item: Item): DndMonsterBase {
  const { data, provenance } = dndCustomContentPayload(item).entry;
  return { kind: "campaign", id: item.id, version: item.updatedAt, name: item.name, data, provenance };
}

function dndMonsterVariantBases(store: StateStore, campaignId: string): DndMonsterBase[] {
  const bases: DndMonsterBase[] = [];
  for (const threat of dnd5eSrdEncounterThreats()) {
    const base = bundledMonsterBase(threat);
    if (base) bases.push(base);
  }
  for (const item of store.state.items) {
    if (item.type === "monster" && isDndCustomContentItem(item, campaignId)) bases.push(campaignMonsterBase(item));
  }
  return bases.sort((left, right) => left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

type Resolution =
  | { ok: true; base: DndMonsterBase; template?: DndMonsterTemplateRecord }
  | { ok: false; status: 404; resource: "base" | "template"; id: string }
  | { ok: false; status: 409; resource: "base" | "template"; id: string; expectedVersion: string; currentVersion: string };

function resolveDndMonsterVariantInputs(store: StateStore, campaignId: string, draft: DndMonsterVariantDraft): Resolution {
  const baseInput = isRecord(draft?.base) ? (draft.base as unknown as Record<string, unknown>) : {};
  const id = normalizeNonEmptyString(baseInput.id) ?? "";
  const version = normalizeNonEmptyString(baseInput.version) ?? "";
  const kind = baseInput.kind === "bundled" || baseInput.kind === "campaign" ? baseInput.kind : undefined;
  let base: DndMonsterBase | undefined;
  if (kind === "bundled") {
    const threat = dnd5eSrdEncounterThreat(id);
    if (threat) base = bundledMonsterBase(threat);
  } else if (kind === "campaign") {
    const item = store.state.items.find(
      (candidate) => candidate.id === id && candidate.type === "monster" && isDndCustomContentItem(candidate, campaignId),
    );
    if (item) base = campaignMonsterBase(item);
  }
  if (!base) return { ok: false, status: 404, resource: "base", id };
  if (base.version !== version) return { ok: false, status: 409, resource: "base", id, expectedVersion: version, currentVersion: base.version };
  const templateInput = isRecord(draft?.template) ? (draft.template as unknown as Record<string, unknown>) : undefined;
  if (!templateInput) return { ok: true, base };
  const templateId = normalizeNonEmptyString(templateInput.id) ?? "";
  const templateVersion = normalizeNonEmptyString(templateInput.version) ?? "";
  const templateItem = store.state.items.find((item) => item.id === templateId && isDndMonsterTemplateItem(item, campaignId));
  if (!templateItem) return { ok: false, status: 404, resource: "template", id: templateId };
  const template = dndMonsterTemplatePayload(templateItem).template;
  return template.version === templateVersion
    ? { ok: true, base, template }
    : { ok: false, status: 409, resource: "template", id: template.id, expectedVersion: templateVersion, currentVersion: template.version };
}

function resolutionError(reply: FastifyReply, result: Exclude<Resolution, { ok: true }>): FastifyReply {
  if (result.status === 404) return notFound(reply, `Monster variant ${result.resource} not found`);
  return reply
    .code(409)
    .send({
      error: "conflict",
      code: `stale_${result.resource}`,
      message: `The monster variant ${result.resource} changed after review. Refresh and preview again.`,
      resourceType: result.resource === "base" ? "monster_base" : "monster_template",
      resourceId: result.id,
      expectedVersion: result.expectedVersion,
      currentVersion: result.currentVersion,
    });
}
