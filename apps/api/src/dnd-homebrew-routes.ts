import type { DndHomebrewApply, DndHomebrewInput, DndHomebrewPreview, DndHomebrewReceipt } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, type Actor, type CompendiumCatalogEntry, type Item } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import { DND_5E_SRD_SYSTEM_ID, planDndHomebrew, readDndControlledCreature } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { dndCustomContentPayload, isDndCustomContentItem } from "./campaign-compendium.js";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { requireContentEditor } from "./dnd-content-items.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { cloneRecord, hashStableJson } from "./stable-json.js";
import { findSystemActor } from "./system-actor-access.js";

type Params = { campaignId: string };
type ReviewRequest = FastifyRequest<{ Params: Params; Body: DndHomebrewInput }>;

function id(value: unknown): value is string {
  return typeof value === "string" && value.length <= 200 && !!value.trim() && value === value.trim();
}
function validTarget(target: unknown): target is DndHomebrewInput["target"] {
  if (!isRecord(target)) return false;
  if (target.mode === "grant") return Object.keys(target).length === 2 && id(target.actorId);
  return target.mode === "create" &&
    Object.keys(target).every((key) => ["mode", "name", "ownerUserId", "templateId", "standardArrayAssignment", "classSkills"].includes(key)) &&
    typeof target.name === "string" && !!target.name.trim() && target.name.length <= 120 && !/[\u0000-\u001f\u007f]/u.test(target.name) &&
    (target.ownerUserId === undefined || id(target.ownerUserId)) && (target.templateId === undefined || id(target.templateId)) &&
    isRecord(target.standardArrayAssignment) && Object.keys(target.standardArrayAssignment).length === 6 &&
    Array.isArray(target.classSkills) && target.classSkills.length <= 30 && target.classSkills.every(id);
}

function reviewHomebrew(deps: AuthenticatedCampaignRoutes, request: ReviewRequest, reply: FastifyReply, applying = false) {
  const { store } = deps;
  const { campaignId } = request.params;
  const userId = requireContentEditor(deps, request, reply);
  if (typeof userId !== "string") return { response: userId };
  const body = request.body;
  const keys = ["expectedUpdatedAt", "entries", "target", "size", "featsForAdvancement", ...(applying ? ["reviewHash"] : [])];
  if (!isRecord(body) || Object.keys(body).some((key) => !keys.includes(key)) || !validTarget(body.target) ||
      (body.size !== undefined && !id(body.size)) || (body.featsForAdvancement !== undefined && typeof body.featsForAdvancement !== "boolean") ||
      !Array.isArray(body.entries) || body.entries.length < 1 || body.entries.length > 24 ||
      !body.entries.every((entry) => isRecord(entry) && Object.keys(entry).length === 2 && id(entry.itemId) && id(entry.updatedAt))) {
    return { response: badRequest(reply, "Choose a character and 1 to 24 campaign entries with their exact revisions.") };
  }
  const { entries, expectedUpdatedAt, target, size, featsForAdvancement } = body;
  const create = target.mode === "create";
  for (const permission of ["actor.read", "actor.readPrivate", create ? "actor.create" : "actor.update"] as const) {
    if (!canCampaign(store, userId, campaignId, permission)) return { response: forbidden(reply, "Missing permission: " + permission) };
  }
  const campaign = store.state.campaigns.find((row) => row.id === campaignId);
  if (!campaign) return { response: notFound(reply, "Campaign not found") };
  const systemId = DND_5E_SRD_SYSTEM_ID;
  const current = target.mode === "grant" ? findSystemActor(store, campaignId, systemId, target.actorId) : undefined;
  if (!create && !current) return { response: notFound(reply, "Character not found") };
  if (current && readDndControlledCreature(current)?.status === "active") {
    return { response: conflict(reply, "End the active transformation or summon before changing this character.") };
  }
  const revision = current ?? campaign;
  const valid = requireExpectedRevision(reply, {
    resourceId: revision.id, resourceType: current ? "actor" : "campaign", currentUpdatedAt: revision.updatedAt, expectedUpdatedAt,
    label: current ? "Character" : "Campaign", current: { id: revision.id, updatedAt: revision.updatedAt },
  });
  if (valid !== true) return { response: valid };
  const owner = target.mode === "create" ? activeCampaignSeat(store.state, campaignId, target.ownerUserId ?? userId) : undefined;
  if (create && (!owner || !["player", "gm", "owner", "assistant_gm"].includes(owner.member.role) ||
      !canCampaign(store, owner.member.userId, campaignId, "actor.read"))) {
    return { response: badRequest(reply, "Choose an active player or game master at this table.") };
  }
  const sources: CompendiumCatalogEntry[] = [];
  for (const { itemId, updatedAt } of entries) {
    const item = store.state.items.find((row) => row.id === itemId && isDndCustomContentItem(row, campaignId));
    if (!item) return { response: notFound(reply, "Campaign entry not found. Refresh the library.") };
    const unchanged = requireExpectedRevision(reply, {
      resourceId: item.id, resourceType: "item", currentUpdatedAt: item.updatedAt, expectedUpdatedAt: updatedAt,
      label: "Campaign entry", current: { id: item.id, updatedAt: item.updatedAt },
    });
    if (unchanged !== true) return { response: unchanged };
    sources.push(dndCustomContentPayload(item).entry);
  }
  // Fixed review identity keeps previews read-only. Real IDs are issued only on commit.
  const seed: Actor = current ?? {
    id: "preview", name: target.mode === "create" ? target.name.trim() : "", systemId, campaignId, type: "character",
    data: {}, ownerUserId: owner?.member.userId, permissions: {}, createdAt: campaign.updatedAt, updatedAt: campaign.updatedAt,
  };
  const owned = current ? actorItems(store, current) : [];
  const input = { target, expectedUpdatedAt, entries, size, featsForAdvancement };
  try {
    const plan = planDndHomebrew(seed, owned, input, sources);
    for (const item of plan.items) {
      for (const formula of [item.data.damage, item.data.damageFormula, item.data.healingFormula]) {
        if (typeof formula === "string" && parseFormula(formula).some((term) => term.type === "binding")) {
          throw new Error("Use dice and numbers in " + item.name + " instead of references.");
        }
      }
    }
    const reviewHash = hashStableJson([campaignId, userId, owner?.member, input, current, owned, plan]);
    const preview: DndHomebrewPreview = { ...plan.preview, reviewHash };
    return { campaign, userId, current, seed, plan, preview };
  } catch (error) {
    return { response: badRequest(reply, error instanceof Error ? error.message : "Review these campaign choices.") };
  }
}

export function registerDndHomebrewRoutes(app: FastifyInstance, deps: AuthenticatedCampaignRoutes) {
  const { store, broadcast } = deps;
  app.post<{ Params: Params; Body: DndHomebrewInput }>(
    "/api/v1/campaigns/:campaignId/dnd/custom-content/characters/preview", async (request, reply) => {
      const result = reviewHomebrew(deps, request, reply);
      if ("response" in result) return result.response;
      return reply.header("Cache-Control", "private, no-store").send(result.preview);
    },
  );

  app.post<{ Params: Params; Body: DndHomebrewApply }>(
    "/api/v1/campaigns/:campaignId/dnd/custom-content/characters/apply", async (request, reply) => {
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Applying homebrew requires an Idempotency-Key header.");
      if (!normalizeNonEmptyString(request.body?.expectedUpdatedAt) || !normalizeNonEmptyString(request.body?.reviewHash)) {
        return badRequest(reply, "Preview this character and keep the reviewed revision and reviewHash.");
      }
      const result = reviewHomebrew(deps, request, reply, true);
      if ("response" in result) return result.response;
      const { preview, plan, current, userId, seed, campaign } = result;
      if (request.body.reviewHash !== preview.reviewHash) return conflict(reply, "These choices or the sheet changed. Preview again before applying.");
      const { campaignId, systemId } = seed;
      const data = cloneRecord(plan.data);
      const actor: Actor = current ?? createTimestamped("act", {
        campaignId, systemId, name: seed.name, ownerUserId: seed.ownerUserId, type: "character", data, permissions: {},
      });
      const items: Item[] = plan.items.map(({ type, name, data: fields }) => createTimestamped("itm", {
        campaignId, systemId, actorId: actor.id, worldId: actor.worldId, type, name, data: cloneRecord(fields),
      }));
      if (current) {
        current.data = data;
        current.updatedAt = nextRevisionTimestamp(current.updatedAt);
      } else {
        store.state.actors.push(actor);
        campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      }
      store.state.items.push(...items);
      appendServerAuditLog(store, userId, {
        campaignId, targetId: actor.id, targetType: "actor", action: current ? "dnd.homebrew.grant" : "dnd.homebrew.create",
        before: { updatedAt: request.body.expectedUpdatedAt },
        after: { actorUpdatedAt: actor.updatedAt, entries: request.body.entries, itemCount: items.length },
      });
      store.save();
      broadcast(createEvent({ campaignId, actorUserId: userId, targetId: actor.id, type: current ? "actor.updated" : "actor.created", payload: actor }));
      for (const item of items) broadcast(createEvent({ campaignId, actorUserId: userId, targetId: item.id, type: "item.created", payload: item }));
      return { actorId: actor.id, updatedAt: actor.updatedAt, campaignUpdatedAt: campaign.updatedAt, itemCount: items.length } satisfies DndHomebrewReceipt;
    },
  );
}
