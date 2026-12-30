/** Item records. */
import { createEvent, createTimestamped, type EngineEvent, isDndCustomLibraryItem, type Item } from "@open-tabletop/core";
import { DND5E_MERCHANT_DATA_KEY, DND5E_MERCHANT_ITEM_TYPE, DND_5E_SRD_SYSTEM_ID, parseDnd5eSrdItemManagedData } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { changedRecordRoots } from "./app-values.js";
import {
  canCampaign, canReadItemPrivateData, itemAudienceChange, itemPayloadForUser, listedItemForUser, visibleItemsForUser,
} from "./campaign-record-access.js";
import { isDeclarativeSystem } from "./declarative-system-host.js";
import { assertDeclarativeSystemRecord, resolvePinnedDeclarativeSystem } from "./declarative-system-state.js";
import { dndInventoryDepartureBlocker } from "./dnd-inventory.js";
import { findRegisteredSystem } from "./registries.js";
import { currentUserId, requireCampaignActiveOrganization, requireCampaignPermission, requireUser } from "./request-access.js";
import type { EngineEventDispatchOptions } from "./request-durability.js";
import {
  dndManagedItemRoots, dndManagedDataBoundaryError, type ItemPatchBody, rawPatchManualOverrideReason,
} from "./request-patches.js";
import { advanceCampaignAggregateRevision, requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { DEFAULT_SYSTEM_ID } from "./system-catalog.js";

// An actor editor can grant equipment, but cannot open a shop or edit its roll ledger.
function merchantRecord(item: Pick<Item, "systemId" | "type" | "data">) {
  return item.systemId === DND_5E_SRD_SYSTEM_ID &&
    (item.type === DND5E_MERCHANT_ITEM_TYPE || item.data[DND5E_MERCHANT_DATA_KEY] !== undefined);
}

export interface ItemRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

export function registerItemRoutes(
  app: FastifyInstance,
  { store, broadcast }: ItemRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/items", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return visibleItemsForUser(store, userId, request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string }; Body: Record<string, unknown> }>("/api/v1/campaigns/:campaignId/items", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actorId = request.body.actorId === undefined || request.body.actorId === null ? undefined : String(request.body.actorId);
    if (actorId !== undefined && !store.state.actors.some((actor) => actor.id === actorId && actor.campaignId === request.params.campaignId)) {
      return badRequest(reply, "Item actorId must reference an actor in the same campaign");
    }
    const worldId = request.body.worldId === undefined || request.body.worldId === null ? undefined : String(request.body.worldId);
    if (worldId && !store.state.worlds.some((world) => world.id === worldId && world.campaignId === request.params.campaignId)) {
      return badRequest(reply, "Item worldId must reference a world in the same campaign");
    }
    if (request.body.data !== undefined && !isRecord(request.body.data)) return badRequest(reply, "Item data must be an object");
    const systemId = String(request.body.systemId ?? (actorId ? store.state.actors.find((actor) => actor.id === actorId)?.systemId : undefined) ?? store.state.campaigns.find((campaign) => campaign.id === request.params.campaignId)?.defaultSystemId ?? DEFAULT_SYSTEM_ID);
    if (!findRegisteredSystem(store.state, systemId)) return badRequest(reply, "Item systemId must reference an installed system");
    const definition = isDeclarativeSystem(store.state, systemId) ? resolvePinnedDeclarativeSystem(store.state, request.params.campaignId, systemId).manifest.definition : undefined;
    const item = createTimestamped("itm", { campaignId: request.params.campaignId, worldId, systemId, actorId, type: String(request.body.type ?? definition?.itemTypes[0] ?? "gear"), name: String(request.body.name ?? "New Item"), data: request.body.data ?? structuredClone(definition?.itemDefaults ?? {}) }) satisfies Item;
    if (merchantRecord(item)) return badRequest(reply, "Create shops through the merchant controls");
    assertDeclarativeSystemRecord(store.state, "items", item);
    if (item.systemId === DND_5E_SRD_SYSTEM_ID) {
      const validationError = dndManagedDataBoundaryError(parseDnd5eSrdItemManagedData(item));
      if (validationError) return badRequest(reply, validationError);
    }
    store.state.items.push(item);
    const campaign = advanceCampaignAggregateRevision(store, item.campaignId);
    store.save();
    broadcast(createEvent({ campaignId: item.campaignId, type: "item.created", actorUserId: userId, targetId: item.id, payload: item }));
    if (campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return itemPayloadForUser(store, userId, item);
  });

  app.get<{ Params: { itemId: string } }>("/api/v1/items/:itemId", async (request, reply) => {
    const item = store.state.items.find((candidate) => candidate.id === request.params.itemId);
    if (!item) return notFound(reply, "Item not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, item.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return listedItemForUser(store, userId, item) ?? notFound(reply, "Item not found");
  });

  app.patch<{ Params: { itemId: string }; Body: ItemPatchBody }>("/api/v1/items/:itemId", async (request, reply) => {
    const item = store.state.items.find((candidate) => candidate.id === request.params.itemId);
    if (!item) return notFound(reply, "Item not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, item.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (isDndCustomLibraryItem(item) && !canCampaign(store, userId, item.campaignId, "campaign.update")) return notFound(reply, "Item not found");
    const actor = item.actorId ? store.state.actors.find((candidate) => candidate.id === item.actorId) : undefined;
    const nextActorId = request.body.actorId === null ? undefined : request.body.actorId !== undefined ? String(request.body.actorId) : item.actorId;
    const nextActor = nextActorId ? store.state.actors.find((candidate) => candidate.id === nextActorId && candidate.campaignId === item.campaignId) : undefined;
    if (nextActorId && !nextActor) return badRequest(reply, "Item actorId must reference an actor in the same campaign");
    const nextWorldId = request.body.worldId === null ? undefined : request.body.worldId !== undefined ? String(request.body.worldId) : item.worldId;
    if (nextWorldId && !store.state.worlds.some((world) => world.id === nextWorldId && world.campaignId === item.campaignId)) {
      return badRequest(reply, "Item worldId must reference a world in the same campaign");
    }
    if (merchantRecord(item) || merchantRecord({ ...item, type: request.body.type ?? item.type, data: request.body.data ?? item.data })) {
      return forbidden(reply, "Use the merchant controls to change a shop");
    }
    const canUpdateCampaign = canCampaign(store, userId, item.campaignId, "actor.update");
    const canUpdateOwned = actor?.ownerUserId === userId && canCampaign(store, userId, item.campaignId, "actor.updateOwned");
    const canUpdateNextOwned = nextActor?.ownerUserId === userId && canCampaign(store, userId, item.campaignId, "actor.updateOwned");
    if (!canUpdateCampaign && !canUpdateOwned && !canUpdateNextOwned) return forbidden(reply, "Missing permission: actor.update");
    const itemRevision = requireExpectedRevision(reply, { resourceType: "item", resourceId: item.id, currentUpdatedAt: item.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, current: itemPayloadForUser(store, userId, item), label: "Item" });
    if (itemRevision !== true) return itemRevision;
    const manualOverrideReason = rawPatchManualOverrideReason(request.body.manualOverrideReason);
    if (!manualOverrideReason.ok) return badRequest(reply, manualOverrideReason.error);
    const reassignsItem = request.body.actorId !== undefined && nextActorId !== item.actorId;
    if (reassignsItem && !canReadItemPrivateData(store, userId, item.campaignId, item)) {
      return forbidden(reply, "Missing permission: actor.readPrivate");
    }
    if (request.body.data !== undefined && !isRecord(request.body.data)) return badRequest(reply, "Item data must be an object");
    const nextItemType = request.body.type ?? item.type;
    const nextItemData = request.body.data ?? item.data;
    const changedDataRoots = request.body.data === undefined ? [] : changedRecordRoots(item.data, request.body.data);
    const dndManagedRoots = item.systemId === DND_5E_SRD_SYSTEM_ID ? [...(reassignsItem ? ["actorId"] : []), ...(request.body.type !== undefined && request.body.type !== item.type ? ["type"] : []), ...dndManagedItemRoots(item.data, nextItemData, changedDataRoots)] : [];
    const uniqueDndManagedRoots = [...new Set(dndManagedRoots)].sort();
    if (uniqueDndManagedRoots.length > 0) {
      if (!manualOverrideReason.value) {
        return reply.code(409).send({ error: "conflict", code: "rules_managed_patch_requires_review", message: `Rules-managed D&D item fields require a reviewed mutation route or a campaign-manager manual override: ${uniqueDndManagedRoots.join(", ")}`, resourceType: "item", resourceId: item.id, managedRoots: uniqueDndManagedRoots });
      }
      if (!canUpdateCampaign) return forbidden(reply, "Only a campaign actor manager can manually override rules-managed D&D item fields");
    }
    const departureBlocker = reassignsItem && dndInventoryDepartureBlocker(store, item, actor, true);
    if (departureBlocker) return conflict(reply, departureBlocker);
    const candidateItem = { ...item, actorId: nextActorId, worldId: nextWorldId, type: nextItemType, data: nextItemData };
    if ((request.body.data !== undefined || request.body.type !== undefined) && item.systemId === DND_5E_SRD_SYSTEM_ID) {
      const validationError = dndManagedDataBoundaryError(parseDnd5eSrdItemManagedData(candidateItem), Boolean(manualOverrideReason.value));
      if (validationError) return badRequest(reply, validationError);
    }
    if (!canUpdateCampaign && item.systemId === DND_5E_SRD_SYSTEM_ID && isRecord(nextItemData) && (["costGp", "compendiumId", "compendiumEntryId", "merchantId", "merchantCatalogEntryId", "purchasedForGp"] as const).some((key) => !Object.is(nextItemData[key], item.data[key]))) {
      return badRequest(reply, "D&D commerce valuation and provenance fields can only be changed by a campaign manager");
    }
    if (item.systemId === DND_5E_SRD_SYSTEM_ID && nextItemType === "spell" && isRecord(nextItemData) && nextItemData.alwaysPrepared === true && nextItemData.prepared === false) {
      return badRequest(reply, "An always-prepared spell cannot be unprepared");
    }
    if (item.systemId === DND_5E_SRD_SYSTEM_ID && nextItemType === "spell" && isRecord(nextItemData) && (item.data.classSpell === true || nextItemData.classSpell === true) && nextItemData.prepared !== item.data.prepared) {
      return badRequest(reply, "Rules-managed D&D class spell preparation requires a reviewed preview and apply");
    }
    assertDeclarativeSystemRecord(store.state, "items", structuredClone(candidateItem));
    const audienceChange = itemAudienceChange(store, item, candidateItem);
    if (request.body.name !== undefined) item.name = request.body.name;
    if (request.body.type !== undefined) item.type = request.body.type;
    if (request.body.actorId !== undefined) item.actorId = nextActorId;
    if (request.body.worldId !== undefined) item.worldId = nextWorldId;
    if (request.body.data !== undefined) item.data = request.body.data;
    const previousUpdatedAt = item.updatedAt;
    item.updatedAt = nextRevisionTimestamp(item.updatedAt);
    if (uniqueDndManagedRoots.length > 0) {
      appendServerAuditLog(store, userId, { campaignId: item.campaignId, action: "item.dndManualOverride", targetType: "item", targetId: item.id, before: { updatedAt: previousUpdatedAt, managedRoots: uniqueDndManagedRoots }, after: { updatedAt: item.updatedAt, managedRoots: uniqueDndManagedRoots, reason: manualOverrideReason.value } });
    }
    store.save();
    if (actor) {
      broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.updated", targetId: actor.id, payload: actor }));
    }
    if (nextActor && nextActor.id !== actor?.id) {
      broadcast(createEvent({ campaignId: nextActor.campaignId, type: "actor.updated", targetId: nextActor.id, payload: nextActor }));
    }
    broadcast(createEvent({ campaignId: item.campaignId, type: "item.updated", actorUserId: userId, targetId: item.id, payload: item }), audienceChange);
    return itemPayloadForUser(store, userId, item, [actor?.id, nextActor?.id]);
  });

  app.delete<{ Params: { itemId: string } }>("/api/v1/items/:itemId", async (request, reply) => {
    const index = store.state.items.findIndex((candidate) => candidate.id === request.params.itemId);
    const item = store.state.items[index];
    if (!item) return notFound(reply, "Item not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, item.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (isDndCustomLibraryItem(item) && !canCampaign(store, userId, item.campaignId, "campaign.update")) return notFound(reply, "Item not found");
    const actor = item.actorId ? store.state.actors.find((candidate) => candidate.id === item.actorId && candidate.campaignId === item.campaignId) : undefined;
    if (merchantRecord(item) && !canCampaign(store, userId, item.campaignId, "campaign.update"))
      return forbidden(reply, "Only shop managers can delete shops");
    const canDelete = canCampaign(store, userId, item.campaignId, "actor.delete");
    const canDeleteOwned = actor?.ownerUserId === userId && canCampaign(store, userId, item.campaignId, "actor.updateOwned");
    if (!canDelete && !canDeleteOwned) return forbidden(reply, "Missing permission: actor.delete");
    const departureBlocker = dndInventoryDepartureBlocker(store, item, actor);
    if (departureBlocker) return conflict(reply, departureBlocker);
    store.state.items.splice(index, 1);
    appendServerAuditLog(store, userId, { campaignId: item.campaignId, action: "item.delete", targetType: "item", targetId: item.id, before: item, after: { deleted: true } });
    store.save();
    broadcast(createEvent({ campaignId: item.campaignId, type: "item.deleted", actorUserId: userId, targetId: item.id, payload: item }), itemAudienceChange(store, item));
    return item;
  });
}
