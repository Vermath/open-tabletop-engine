import {
  canCampaign,
  canReadActorPrivateData,
  canUpdateActorForUser,
  actorPayloadForUser,
  itemAudienceChange,
  itemPayloadForUser,
} from "./campaign-record-access.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createId,
  createTimestamped,
  type Actor,
  type Item,
  type Dnd5eMerchantCatalogEntry,
  type Dnd5eMerchantData,
  type Dnd5ePartyStashData,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  DND5E_INVENTORY_METADATA_KEY,
  DND5E_LOOT_DATA_KEY,
  DND5E_MERCHANT_DATA_KEY,
  DND5E_MERCHANT_ITEM_TYPE,
  DND5E_PARTY_STASH_DATA_KEY,
  DND5E_PARTY_STASH_ITEM_TYPE,
  dnd5eAmmunitionCapacity,
  dnd5eAssertMerchantData,
  dnd5eAttackAmmunition,
  dnd5eGearUses,
  dnd5eInventoryCanSupply,
  dnd5eInventoryItem,
  dnd5eSrdAttunementState,
  dnd5eSrdItemModifiersAreActive,
  dnd5eCurrencyAdd,
  dnd5eCurrencyFromCopper,
  dnd5eCurrencyToCopper,
  dnd5eInventoryApplyPatch,
  dnd5eInventoryAssertGraph,
  dnd5eInventoryItemsForOwner,
  dnd5eInventoryMetadata,
  dnd5eInventoryOwner,
  dnd5eInventorySummary,
  dnd5eInventoryTransferPlan,
  dnd5eMerchantData,
  dnd5eMerchantLinePrice,
  dnd5ePartyStashData,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import type {
  DndInventoryAmmunitionBody,
  DndInventoryItemPatchBody,
  DndInventoryTransferBody,
  DndMerchantCommerceBody,
  DndMerchantMutationBody,
  DndPartyStashCreateBody,
} from "./dnd-inventory-route-types.js";
import { cloneRecord } from "./stable-json.js";
import { broadcastActorUpdated, saveCampaignRecord } from "./campaign-record-write.js";
import {
  activeInventoryUser,
  inventoryOwnerForUser,
  dndInventoryActor,
  requireInventoryRevision,
  campaignDndPartyStash,
  campaignDndMerchant,
  dndInventoryOwnerRef,
  dndInventoryOwnerResource,
  canUpdateDndInventoryOwner,
  dndInventoryOwnerRevisionGuard,
  dndInventoryOverview,
  normalizeDndMerchantMutation,
  dndMerchantCatalogItemData,
  dndMerchantCatalogEntryForSoldItem,
  dndSaleUnit,
} from "./dnd-inventory.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";

export function registerDndInventoryRoutes(app: FastifyInstance, dependencies: ContentRouteDependencies) {
  const { store, broadcast, requireCampaignPermission, currentUserId, requireUser } = dependencies;

  app.get<{ Params: { campaignId: string }; Querystring: { actorId?: string } }>(
    "/api/v1/campaigns/:campaignId/dnd/inventory",
    async (request, reply) => {
      const allowed = requireCampaignPermission(
        store,
        reply,
        request.headers,
        request.params.campaignId,
        "actor.read",
      );
      if (allowed !== true) return allowed;
      const userId = currentUserId(store, request.headers)!;
      const actorId = normalizeNonEmptyString(request.query.actorId);
      const actor = dndInventoryActor(store, request.params.campaignId, actorId);
      if (actorId && !actor) return notFound(reply, "D&D actor not found");
      if (actor && !canReadActorPrivateData(store, userId, actor.campaignId, actor))
        return forbidden(reply, "Missing permission: actor.readPrivate");
      return dndInventoryOverview(store, userId, request.params.campaignId, actor);
    },
  );

  app.post<{ Params: { campaignId: string }; Body: DndPartyStashCreateBody }>(
    "/api/v1/campaigns/:campaignId/dnd/party-stash",
    async (request, reply) => {
      const allowed = requireCampaignPermission(
        store,
        reply,
        request.headers,
        request.params.campaignId,
        "campaign.update",
      );
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Creating a party stash requires an Idempotency-Key header");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const campaignRevision = requireExpectedRevision(reply, {
        resourceType: "campaign",
        resourceId: campaign.id,
        currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt,
        current: campaign,
        label: "Campaign",
      });
      if (campaignRevision !== true) return campaignRevision;
      if (campaignDndPartyStash(store, campaign.id))
        return conflict(reply, "This campaign already has a party stash");
      const name =
        request.body?.name === undefined ? "Party Stash" : normalizeNonEmptyString(request.body.name);
      if (!name || name.length > 120) return badRequest(reply, "name must be 1 to 120 characters");
      const capacityLb =
        request.body?.capacityLb === undefined || request.body.capacityLb === null
          ? undefined
          : Number(request.body.capacityLb);
      if (
        capacityLb !== undefined &&
        (!Number.isFinite(capacityLb) || capacityLb <= 0 || capacityLb > 10_000_000)
      )
        return badRequest(reply, "capacityLb must be greater than 0 and no more than 10000000");
      if (request.body?.currency !== undefined && !isRecord(request.body.currency))
        return badRequest(reply, "currency must be an object");
      const stashData: Dnd5ePartyStashData = {
        version: 1,
        name,
        ...(capacityLb !== undefined ? { capacityLb } : {}),
        currency: dnd5eCurrencyFromCopper(dnd5eCurrencyToCopper(request.body?.currency)),
      };
      const stash = createTimestamped("itm", {
        campaignId: campaign.id,
        systemId: DND_5E_SRD_SYSTEM_ID,
        type: DND5E_PARTY_STASH_ITEM_TYPE,
        name,
        data: { [DND5E_PARTY_STASH_DATA_KEY]: stashData },
      }) satisfies Item;
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      store.state.items.push(stash);
      saveCampaignRecord(dependencies, userId, stash, {
        event: "item.created",
        action: "dnd.partyStashCreated",
        targetType: "item",
        after: { name, capacityLb, updatedAt: stash.updatedAt },
      });
      return reply.code(201).send({
        partyStash: stash,
        summary: dnd5eInventorySummary({ kind: "party_stash", stashId: stash.id }, store.state.items, {
          capacityLb, currency: stashData.currency,
        }),
      });
    },
  );

  app.post<{ Params: { campaignId: string }; Body: DndMerchantMutationBody }>(
    "/api/v1/campaigns/:campaignId/dnd/merchants",
    async (request, reply) => {
      const allowed = requireCampaignPermission(
        store,
        reply,
        request.headers,
        request.params.campaignId,
        "campaign.update",
      );
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Creating a merchant requires an Idempotency-Key header");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const campaignRevision = requireExpectedRevision(reply, {
        resourceType: "campaign",
        resourceId: campaign.id,
        currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt,
        current: campaign,
        label: "Campaign",
      });
      if (campaignRevision !== true) return campaignRevision;
      const normalized = normalizeDndMerchantMutation(store, campaign.id, request.body ?? {});
      if (!normalized.ok) return badRequest(reply, normalized.error);
      const merchant = createTimestamped("itm", {
        campaignId: campaign.id,
        systemId: DND_5E_SRD_SYSTEM_ID,
        type: DND5E_MERCHANT_ITEM_TYPE,
        name: normalized.value.name,
        data: { [DND5E_MERCHANT_DATA_KEY]: normalized.value },
      }) satisfies Item;
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      store.state.items.push(merchant);
      saveCampaignRecord(dependencies, userId, merchant, {
        event: "item.created",
        action: "dnd.merchantCreated",
        targetType: "item",
        after: {
          name: merchant.name,
          catalogEntries: normalized.value.catalog.length,
          tracksCurrency: Boolean(normalized.value.currency),
        },
      });
      return reply.code(201).send({
        merchant,
        warnings: normalized.value.currency
          ? []
          : ["Merchant liquidity is manual; purchases and sales will not track merchant cash"],
      });
    },
  );

  app.patch<{ Params: { campaignId: string; merchantId: string }; Body: DndMerchantMutationBody }>(
    "/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId",
    async (request, reply) => {
      const allowed = requireCampaignPermission(
        store,
        reply,
        request.headers,
        request.params.campaignId,
        "campaign.update",
      );
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Updating a merchant requires an Idempotency-Key header");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      const merchant = campaignDndMerchant(store, request.params.campaignId, request.params.merchantId);
      if (!campaign || !merchant) return notFound(reply, "Merchant not found");
      const merchantRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, merchant),
        request.body?.expectedUpdatedAt,
        "Merchant",
      );
      if (merchantRevision !== true) return merchantRevision;
      const campaignRevision = requireExpectedRevision(reply, {
        resourceType: "campaign",
        resourceId: campaign.id,
        currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt,
        current: campaign,
        label: "Campaign",
      });
      if (campaignRevision !== true) return campaignRevision;
      const current = dnd5eMerchantData(merchant)!;
      const normalized = normalizeDndMerchantMutation(store, campaign.id, request.body ?? {}, current);
      if (!normalized.ok) return badRequest(reply, normalized.error);
      const before = {
        updatedAt: merchant.updatedAt,
        catalogEntries: current.catalog.length,
        tracksCurrency: Boolean(current.currency),
      };
      const changedAt = nextRevisionTimestamp([campaign.updatedAt, merchant.updatedAt].sort().at(-1)!);
      merchant.name = normalized.value.name;
      merchant.data = { ...merchant.data, [DND5E_MERCHANT_DATA_KEY]: normalized.value };
      merchant.updatedAt = changedAt;
      campaign.updatedAt = changedAt;
      saveCampaignRecord(dependencies, userId, merchant, {
        event: "item.updated",
        action: "dnd.merchantUpdated",
        targetType: "item",
        before,
        after: {
          updatedAt: changedAt,
          catalogEntries: normalized.value.catalog.length,
          tracksCurrency: Boolean(normalized.value.currency),
        },
      });
      return {
        merchant,
        warnings: normalized.value.currency
          ? []
          : ["Merchant liquidity is manual; purchases and sales will not track merchant cash"],
      };
    },
  );

  app.patch<{ Params: { campaignId: string; itemId: string }; Body: DndInventoryItemPatchBody }>(
    "/api/v1/campaigns/:campaignId/dnd/inventory/items/:itemId",
    async (request, reply) => {
      const item = store.state.items.find(
        (candidate) =>
          candidate.id === request.params.itemId &&
          candidate.campaignId === request.params.campaignId &&
          candidate.systemId === DND_5E_SRD_SYSTEM_ID,
      );
      if (!item || !dnd5eInventoryItem(item)) return notFound(reply, "Inventory item not found");
      const owner = dnd5eInventoryOwner(item);
      if (!owner) return badRequest(reply, "Item is not in an actor inventory or party stash");
      const ownerResource = dndInventoryOwnerResource(store, item.campaignId, owner);
      if (!ownerResource) return conflict(reply, "Inventory owner no longer exists");
      const userId = activeInventoryUser(dependencies, reply, request.headers, item.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canUpdateDndInventoryOwner(store, userId, owner, ownerResource))
        return forbidden(
          reply,
          owner.kind === "actor" ? "Missing permission: actor.update" : "Missing permission: campaign.update",
        );
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Updating inventory requires an Idempotency-Key header");
      const itemRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, item),
        request.body?.expectedUpdatedAt,
        "Item",
      );
      if (itemRevision !== true) return itemRevision;
      const ownerRevision = dndInventoryOwnerRevisionGuard(
        store,
        reply,
        userId,
        owner,
        ownerResource,
        request.body?.expectedOwnerUpdatedAt,
        "Inventory owner",
      );
      if (ownerRevision !== true) return ownerRevision;
      let candidate: Item;
      try {
        candidate = dnd5eInventoryApplyPatch(item, request.body ?? {});
        if (owner.kind === "actor") {
          const actor = ownerResource as Actor;
          if ((request.body?.adjustUses ?? 0) < 0 && !dnd5eSrdItemModifiersAreActive(actor, item)) {
            throw new Error("Attune the item before spending its uses");
          }
          if (!dnd5eInventoryMetadata(candidate).quantity && dnd5eSrdAttunementState(actor).attunedItemIds.includes(item.id)) {
            throw new Error("Unattune this item before removing its last copy");
          }
        }
        const candidateItems = store.state.items.map((current) =>
          current.id === item.id ? candidate : current,
        );
        if (
          dnd5eInventoryMetadata(candidate).quantity === 0 &&
          candidateItems.some((current) => dnd5eInventoryMetadata(current).parentItemId === candidate.id)
        )
          throw new Error("A container with contents cannot have zero quantity");
        dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner(candidateItems, owner));
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Invalid inventory update");
      }
      const changedAt = nextRevisionTimestamp([item.updatedAt, ownerResource.updatedAt].sort().at(-1)!);
      const before = dnd5eInventoryMetadata(item);
      item.data = candidate.data;
      item.updatedAt = changedAt;
      ownerResource.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: item.campaignId,
        action: "dnd.inventoryItemUpdated",
        targetType: "item",
        targetId: item.id,
        before,
        after: dnd5eInventoryMetadata(item),
      });
      store.save();
      if (owner.kind === "actor") broadcastActorUpdated(broadcast, ownerResource as Actor);
      else
        broadcast(
          createEvent({
            campaignId: item.campaignId,
            type: "item.updated",
            actorUserId: userId,
            targetId: ownerResource.id,
            payload: ownerResource,
          }),
        );
      broadcast(
        createEvent({
          campaignId: item.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: item.id,
          payload: item,
        }),
      );
      return {
        item: itemPayloadForUser(store, userId, item),
        owner: inventoryOwnerForUser(store, userId, owner, ownerResource),
        summary: dnd5eInventorySummary(
          owner,
          store.state.items,
          owner.kind === "actor"
            ? { actor: ownerResource as Actor, activeAttunedItemIds: dnd5eSrdAttunementState(ownerResource as Actor).activeAttunedItemIds }
            : { capacityLb: dnd5ePartyStashData(ownerResource as Item)?.capacityLb, currency: dnd5ePartyStashData(ownerResource as Item)?.currency },
        ),
      };
    },
  );

  app.post<{ Params: { campaignId: string; itemId: string }; Body: DndInventoryTransferBody }>(
    "/api/v1/campaigns/:campaignId/dnd/inventory/items/:itemId/transfer",
    async (request, reply) => {
      const item = store.state.items.find(
        (candidate) =>
          candidate.id === request.params.itemId &&
          candidate.campaignId === request.params.campaignId &&
          candidate.systemId === DND_5E_SRD_SYSTEM_ID,
      );
      if (!item || !dnd5eInventoryItem(item)) return notFound(reply, "Inventory item not found");
      const sourceOwner = dnd5eInventoryOwner(item);
      const destinationOwner = dndInventoryOwnerRef(request.body?.destination);
      if (!sourceOwner || !destinationOwner)
        return badRequest(reply, "A valid source and destination inventory are required");
      const sourceResource = dndInventoryOwnerResource(store, item.campaignId, sourceOwner);
      const destinationResource = dndInventoryOwnerResource(store, item.campaignId, destinationOwner);
      if (!sourceResource || !destinationResource)
        return notFound(reply, "Inventory source or destination not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, item.campaignId);
      if (typeof userId !== "string") return userId;
      const canUpdateSource = canUpdateDndInventoryOwner(store, userId, sourceOwner, sourceResource);
      const canUpdateDestination =
        destinationOwner.kind === "actor"
          ? canUpdateActorForUser(store, userId, destinationResource as Actor)
          : sourceOwner.kind === "actor"
            ? canUpdateSource
            : canCampaign(store, userId, item.campaignId, "campaign.update");
      if (!canUpdateSource)
        return forbidden(
          reply,
          sourceOwner.kind === "actor"
            ? "Missing permission: actor.update"
            : "Missing permission: campaign.update",
        );
      if (sourceOwner.kind === "party_stash" && !canCampaign(store, userId, item.campaignId, "campaign.update"))
        return forbidden(reply, "Missing permission: campaign.update");
      if (!canUpdateDestination)
        return forbidden(
          reply,
          destinationOwner.kind === "actor"
            ? "Missing permission: actor.update"
            : "Missing permission: campaign.update",
        );
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Transferring inventory requires an Idempotency-Key header");
      const itemRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, item),
        request.body?.expectedUpdatedAt,
        "Item",
      );
      if (itemRevision !== true) return itemRevision;
      const sourceRevision = dndInventoryOwnerRevisionGuard(
        store,
        reply,
        userId,
        sourceOwner,
        sourceResource,
        request.body?.expectedSourceUpdatedAt,
        "Source inventory",
      );
      if (sourceRevision !== true) return sourceRevision;
      const destinationRevision = dndInventoryOwnerRevisionGuard(
        store,
        reply,
        userId,
        destinationOwner,
        destinationResource,
        request.body?.expectedDestinationUpdatedAt,
        "Destination inventory",
      );
      if (destinationRevision !== true) return destinationRevision;
      const quantity = Number(request.body?.quantity ?? 1);
      const changedAt = nextRevisionTimestamp(
        [item.updatedAt, sourceResource.updatedAt, destinationResource.updatedAt].sort().at(-1)!,
      );
      let plan: ReturnType<typeof dnd5eInventoryTransferPlan>;
      try {
        plan = dnd5eInventoryTransferPlan(store.state.items, item.id, quantity, destinationOwner, {
          id: createId("itm"),
          createdAt: changedAt,
          updatedAt: changedAt,
        }, request.body?.destinationParentItemId);
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Inventory transfer failed");
      }
      if (sourceOwner.kind === "actor" && dnd5eSrdAttunementState(sourceResource as Actor).attunedItemIds.some((id) => plan.movedItemIds.includes(id))) {
        return conflict(reply, "Unattune items before moving them or their container to another inventory");
      }
      const audiences = new Map<string, ReturnType<typeof itemAudienceChange>>();
      // A split emits the new slice only. Readers of the original stack
      // also need its lower quantity, even if the destination is private.
      if (plan.createdItem) audiences.set(plan.createdItem.id, itemAudienceChange(store, item));
      for (const update of plan.updatedItems) {
        const current = store.state.items.find((candidate) => candidate.id === update.id)!;
        if (!plan.createdItem) audiences.set(update.id, itemAudienceChange(store, current, update));
        current.actorId = update.actorId;
        current.data = update.data;
        current.updatedAt = changedAt;
      }
      if (plan.createdItem) store.state.items.push(plan.createdItem);
      const owners = sourceResource === destinationResource ? [sourceResource] : [sourceResource, destinationResource];
      for (const owner of owners) owner.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: item.campaignId,
        action: "dnd.inventoryTransferred",
        targetType: "item",
        targetId: item.id,
        before: { owner: sourceOwner, quantity },
        after: { owner: destinationOwner, quantity, movedItemIds: plan.movedItemIds },
      });
      store.save();
      for (const resource of owners) {
        if ("permissions" in resource) broadcastActorUpdated(broadcast, resource);
        else
          broadcast(
            createEvent({
              campaignId: item.campaignId,
              type: "item.updated",
              actorUserId: userId,
              targetId: resource.id,
              payload: resource,
            }),
          );
      }
      for (const movedItemId of plan.movedItemIds) {
        const moved = store.state.items.find((candidate) => candidate.id === movedItemId)!;
        broadcast(
          createEvent({
            campaignId: item.campaignId,
            type: movedItemId === plan.createdItem?.id ? "item.created" : "item.updated",
            actorUserId: userId,
            targetId: movedItemId,
            payload: moved,
          }),
          audiences.get(movedItemId),
        );
      }
      return {
        sourceOwner,
        destinationOwner,
        ...(plan.createdItem ? { remainingItem: itemPayloadForUser(store, userId, item) } : {}),
        movedItems: plan.movedItemIds.map((id) => {
          const moved = store.state.items.find((candidate) => candidate.id === id)!;
          return itemPayloadForUser(store, userId, moved);
        }),
        source: inventoryOwnerForUser(store, userId, sourceOwner, sourceResource),
        destination: inventoryOwnerForUser(store, userId, destinationOwner, destinationResource),
      };
    },
  );

  app.post<{ Params: { campaignId: string; weaponItemId: string }; Body: DndInventoryAmmunitionBody }>(
    "/api/v1/campaigns/:campaignId/dnd/inventory/items/:weaponItemId/consume-ammunition",
    async (request, reply) => {
      const weapon = store.state.items.find(
        (candidate) =>
          candidate.id === request.params.weaponItemId &&
          candidate.campaignId === request.params.campaignId &&
          candidate.systemId === DND_5E_SRD_SYSTEM_ID,
      );
      if (!weapon || !dnd5eInventoryItem(weapon)) return notFound(reply, "Weapon item not found");
      const owner = dnd5eInventoryOwner(weapon);
      if (!owner || owner.kind !== "actor")
        return badRequest(reply, "Ammunition can only be consumed for an actor-owned weapon");
      const actor = dndInventoryOwnerResource(store, weapon.campaignId, owner) as Actor | undefined;
      if (!actor) return notFound(reply, "Weapon actor not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, actor.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Missing permission: actor.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Consuming ammunition requires an Idempotency-Key header");
      const ammunitionItemId =
        normalizeNonEmptyString(request.body?.ammunitionItemId) ??
        dnd5eInventoryMetadata(weapon).ammunitionSourceItemId;
      const ammunition = ammunitionItemId
        ? store.state.items.find(
            (candidate) => candidate.id === ammunitionItemId && candidate.campaignId === weapon.campaignId,
          )
        : undefined;
      if (!ammunition || ammunition.actorId !== actor.id || !dnd5eInventoryItem(ammunition)) {
        return notFound(reply, "Linked ammunition item not found");
      }
      if (!dnd5eInventoryCanSupply(weapon, ammunition)) return badRequest(reply, "Choose a matching ammunition stack");
      if (!dnd5eInventoryMetadata(weapon).quantity || !dnd5eSrdItemModifiersAreActive(actor, weapon) || !dnd5eSrdItemModifiersAreActive(actor, ammunition)) {
        return conflict(reply, "Check this weapon's quantity and attunement before spending ammunition");
      }
      const weaponRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, weapon),
        request.body?.expectedUpdatedAt,
        "Weapon",
      );
      if (weaponRevision !== true) return weaponRevision;
      const ammunitionRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, ammunition),
        request.body?.expectedAmmunitionUpdatedAt,
        "Ammunition",
      );
      if (ammunitionRevision !== true) return ammunitionRevision;
      const actorRevision = requireInventoryRevision(
        reply,
        "actor",
        actorPayloadForUser(store, userId, actor),
        request.body?.expectedActorUpdatedAt,
        "Actor",
      );
      if (actorRevision !== true) return actorRevision;
      const amount = Number(request.body?.amount ?? 1);
      const currentQuantity = dnd5eInventoryMetadata(ammunition).quantity;
      if (!Number.isInteger(amount) || amount < 1 || amount > currentQuantity)
        return conflict(reply, `Ammunition quantity is ${currentQuantity}; cannot consume ${amount}`);
      let nextWeapon: Item;
      let nextAmmunition: Item;
      try {
        nextWeapon = dnd5eInventoryApplyPatch(weapon, { ammunitionSourceItemId: ammunition.id });
        nextAmmunition = dnd5eAttackAmmunition(nextWeapon, [ammunition], amount)!;
        const candidateItems = store.state.items.map((item) =>
          item.id === weapon.id ? nextWeapon : item.id === ammunition.id ? nextAmmunition : item,
        );
        dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner(candidateItems, owner));
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Invalid ammunition link");
      }
      const changedAt = nextRevisionTimestamp(
        [weapon.updatedAt, ammunition.updatedAt, actor.updatedAt].sort().at(-1)!,
      );
      weapon.data = nextWeapon.data;
      weapon.updatedAt = changedAt;
      ammunition.data = nextAmmunition.data;
      ammunition.updatedAt = changedAt;
      actor.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "dnd.ammunitionConsumed",
        targetType: "item",
        targetId: ammunition.id,
        before: { quantity: currentQuantity },
        after: { quantity: currentQuantity - amount, amount, weaponItemId: weapon.id },
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: weapon.id,
          payload: weapon,
        }),
      );
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: ammunition.id,
          payload: ammunition,
        }),
      );
      return {
        actor: actorPayloadForUser(store, userId, actor),
        weapon: itemPayloadForUser(store, userId, weapon),
        ammunition: itemPayloadForUser(store, userId, ammunition),
        consumed: amount,
        remaining: currentQuantity - amount,
      };
    },
  );

  app.post<{ Params: { campaignId: string; merchantId: string }; Body: DndMerchantCommerceBody }>(
    "/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId/buy",
    async (request, reply) => {
      const merchant = campaignDndMerchant(store, request.params.campaignId, request.params.merchantId);
      const actorId = normalizeNonEmptyString(request.body?.actorId);
      const actor = dndInventoryActor(store, request.params.campaignId, actorId);
      if (!merchant || !actor) return notFound(reply, "Merchant or D&D actor not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, actor.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canCampaign(store, userId, actor.campaignId, "actor.read"))
        return forbidden(reply, "Missing permission: actor.read");
      if (!canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Missing permission: actor.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Merchant purchases require an Idempotency-Key header");
      const actorRevision = requireInventoryRevision(
        reply,
        "actor",
        actorPayloadForUser(store, userId, actor),
        request.body?.expectedActorUpdatedAt,
        "Actor",
      );
      if (actorRevision !== true) return actorRevision;
      const merchantRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, merchant),
        request.body?.expectedMerchantUpdatedAt,
        "Merchant",
      );
      if (merchantRevision !== true) return merchantRevision;
      const merchantData = dnd5eMerchantData(merchant)!;
      const catalogEntryId = normalizeNonEmptyString(request.body?.catalogEntryId);
      const catalogEntry = merchantData.catalog.find((entry) => entry.id === catalogEntryId);
      if (!catalogEntry) return notFound(reply, "Merchant catalog entry not found");
      const quantity = Number(request.body?.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
        return badRequest(reply, "quantity must be an integer from 1 to 99");
      if (catalogEntry.availableQuantity !== undefined && catalogEntry.availableQuantity < quantity)
        return conflict(reply, `Merchant stock is ${catalogEntry.availableQuantity}`);
      const { totalCopper } = dnd5eMerchantLinePrice(catalogEntry.unitPriceGp, quantity);
      if (dnd5eCurrencyToCopper(actor.data.currency) < totalCopper)
        return conflict(reply, "Insufficient currency");
      const nextActorData = { ...actor.data, currency: dnd5eCurrencyAdd(actor.data.currency, -totalCopper) };
      const nextMerchantData: Dnd5eMerchantData = {
        ...merchantData,
        ...(merchantData.currency ? { currency: dnd5eCurrencyAdd(merchantData.currency, totalCopper) } : {}),
        catalog: merchantData.catalog.map((entry) =>
          entry.id === catalogEntry.id && entry.availableQuantity !== undefined
            ? { ...entry, availableQuantity: entry.availableQuantity - quantity }
            : entry,
        ),
      };
      const existing = store.state.items.find(
        (item) =>
          item.actorId === actor.id &&
          item.data.merchantId === merchant.id &&
          item.data.merchantCatalogEntryId === catalogEntry.id &&
          !dnd5eInventoryMetadata(item).container && !dnd5eAmmunitionCapacity(item) && !dnd5eGearUses(item),
      );
      const changedAt = nextRevisionTimestamp(
        [actor.updatedAt, merchant.updatedAt, existing?.updatedAt ?? ""].sort().at(-1)!,
      );
      const createdItem = createTimestamped("itm", {
        campaignId: actor.campaignId,
        systemId: actor.systemId,
        actorId: actor.id,
        type: catalogEntry.type,
        name: catalogEntry.name,
        data: dndMerchantCatalogItemData(merchant, catalogEntry, quantity, totalCopper),
      }) satisfies Item;
      let candidatePurchasedItem: Item = createdItem;
      try {
        if (existing) {
          const currentQuantity = dnd5eInventoryMetadata(existing).quantity;
          const next = dnd5eInventoryApplyPatch(existing, { quantity: currentQuantity + dnd5eInventoryMetadata(createdItem).quantity });
          candidatePurchasedItem = {
            ...existing,
            data: { ...next.data, purchasedForGp: (dnd5eMerchantLinePrice(Number(existing.data.purchasedForGp ?? 0), 1).totalCopper + totalCopper) / 100 },
            updatedAt: changedAt,
          };
        }
        const candidateItems = existing
          ? store.state.items.map((item) => (item.id === existing.id ? candidatePurchasedItem : item))
          : [...store.state.items, candidatePurchasedItem];
        dnd5eInventoryAssertGraph(
          dnd5eInventoryItemsForOwner(candidateItems, { kind: "actor", actorId: actor.id }),
        );
      } catch (error) {
        return badRequest(
          reply,
          error instanceof Error ? error.message : "Purchased item would make inventory invalid",
        );
      }
      actor.data = nextActorData;
      actor.updatedAt = changedAt;
      merchant.data = { ...merchant.data, [DND5E_MERCHANT_DATA_KEY]: nextMerchantData };
      merchant.updatedAt = changedAt;
      if (existing) {
        existing.data = candidatePurchasedItem.data;
        existing.updatedAt = changedAt;
      } else {
        candidatePurchasedItem.updatedAt = changedAt;
        store.state.items.push(candidatePurchasedItem);
      }
      const purchasedItem = existing ?? candidatePurchasedItem;
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "dnd.merchantPurchase",
        targetType: "item",
        targetId: purchasedItem.id,
        before: {
          actorUpdatedAt: request.body?.expectedActorUpdatedAt,
          merchantUpdatedAt: request.body?.expectedMerchantUpdatedAt,
        },
        after: {
          actorId: actor.id,
          merchantId: merchant.id,
          catalogEntryId: catalogEntry.id,
          quantity,
          totalGp: totalCopper / 100,
        },
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: merchant.id,
          payload: merchant,
        }),
      );
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: existing ? "item.updated" : "item.created",
          actorUserId: userId,
          targetId: purchasedItem.id,
          payload: purchasedItem,
        }),
      );
      const visibleActor = actorPayloadForUser(store, userId, actor);
      return {
        actor: visibleActor,
        merchant: itemPayloadForUser(store, userId, merchant),
        item: itemPayloadForUser(store, userId, purchasedItem),
        purchase: {
          quantity,
          unitPriceGp: catalogEntry.unitPriceGp,
          totalPriceGp: totalCopper / 100,
          currency: visibleActor.data.currency,
        },
        warnings: merchantData.currency
          ? []
          : ["Merchant cash is not tracked; actor payment was still deducted"],
      };
    },
  );

  app.post<{ Params: { campaignId: string; merchantId: string }; Body: DndMerchantCommerceBody }>(
    "/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId/sell",
    async (request, reply) => {
      const merchant = campaignDndMerchant(store, request.params.campaignId, request.params.merchantId);
      const actorId = normalizeNonEmptyString(request.body?.actorId);
      const itemId = normalizeNonEmptyString(request.body?.itemId);
      const actor = dndInventoryActor(store, request.params.campaignId, actorId);
      const item = itemId
        ? store.state.items.find(
            (candidate) =>
              candidate.id === itemId &&
              candidate.actorId === actor?.id &&
              candidate.campaignId === request.params.campaignId,
          )
        : undefined;
      if (!merchant || !actor || !item || !dnd5eInventoryItem(item))
        return notFound(reply, "Merchant, D&D actor, or inventory item not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, actor.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canCampaign(store, userId, actor.campaignId, "actor.read"))
        return forbidden(reply, "Missing permission: actor.read");
      if (!canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Missing permission: actor.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Merchant sales require an Idempotency-Key header");
      const actorRevision = requireInventoryRevision(
        reply,
        "actor",
        actorPayloadForUser(store, userId, actor),
        request.body?.expectedActorUpdatedAt,
        "Actor",
      );
      if (actorRevision !== true) return actorRevision;
      const merchantRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, merchant),
        request.body?.expectedMerchantUpdatedAt,
        "Merchant",
      );
      if (merchantRevision !== true) return merchantRevision;
      const itemRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, item),
        request.body?.expectedItemUpdatedAt,
        "Item",
      );
      if (itemRevision !== true) return itemRevision;
      const metadata = dnd5eInventoryMetadata(item);
      const quantity = Number(request.body?.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > metadata.quantity)
        return badRequest(reply, `quantity must be an integer from 1 to ${metadata.quantity}`);
      if (
        metadata.container || dnd5eAmmunitionCapacity(item) ||
        store.state.items.some((candidate) => dnd5eInventoryMetadata(candidate).parentItemId === item.id)
      )
        return badRequest(reply, "Containers and their contents require manual GM sale handling");
      const merchantData = dnd5eMerchantData(merchant)!;
      const catalogEntry = dndMerchantCatalogEntryForSoldItem(merchant, merchantData, item);
      if (dnd5eSrdAttunementState(actor).attunedItemIds.includes(item.id)) {
        return conflict(reply, "Unattune the item before selling it");
      }
      const counter = dnd5eGearUses(item);
      if (counter && counter.current < counter.max) return conflict(reply, "Partially used gear requires a GM valuation");
      const bundle = dndSaleUnit(store, item, catalogEntry);
      if (quantity % bundle) return badRequest(reply, `Sell this ammunition in complete packs of ${bundle} shots`);
      const soldUnits = quantity / bundle;
      const baseCostGp =
        typeof item.data.costGp === "number" && Number.isFinite(item.data.costGp) && item.data.costGp >= 0
          ? item.data.costGp
          : 0;
      const price = dnd5eMerchantLinePrice(
        catalogEntry?.sellPriceGp ?? catalogEntry?.unitPriceGp ?? baseCostGp, soldUnits,
        catalogEntry?.sellPriceGp === undefined ? merchantData.buybackRate : 1,
      );
      const unitPriceGp = price.unitPriceGp / bundle;
      const totalCopper = price.totalCopper;
      if (merchantData.currency && dnd5eCurrencyToCopper(merchantData.currency) < totalCopper)
        return conflict(reply, "Merchant has insufficient tracked currency");
      const nextItem = dnd5eInventoryApplyPatch(item, { quantity: metadata.quantity - quantity });
      const resaleData = cloneRecord(item.data);
      delete resaleData[DND5E_INVENTORY_METADATA_KEY];
      delete resaleData[DND5E_LOOT_DATA_KEY];
      if (bundle > 1) {
        resaleData.sellByBundle = true;
        resaleData.amountPerPurchase = bundle;
        resaleData.weightLb = metadata.weightLb * bundle;
      }
      const resaleEntry: Dnd5eMerchantCatalogEntry = catalogEntry ?? {
        id: `resale-${item.id}`.slice(0, 80),
        name: item.name,
        type: item.type,
        unitPriceGp: dnd5eMerchantLinePrice(baseCostGp, 1).unitPriceGp,
        availableQuantity: 0,
        ...(normalizeNonEmptyString(item.data.compendiumId)
          ? { compendiumEntryId: normalizeNonEmptyString(item.data.compendiumId)! }
          : {}),
        data: resaleData,
      };
      const nextMerchantData: Dnd5eMerchantData = {
        ...merchantData,
        ...(merchantData.currency ? { currency: dnd5eCurrencyAdd(merchantData.currency, -totalCopper) } : {}),
        catalog: catalogEntry
          ? merchantData.catalog.map((entry) =>
              entry.id === catalogEntry.id && entry.availableQuantity !== undefined
                ? { ...entry, availableQuantity: entry.availableQuantity + soldUnits }
                : entry,
            )
          : [...merchantData.catalog, { ...resaleEntry, availableQuantity: soldUnits }],
      };
      try {
        dnd5eAssertMerchantData(nextMerchantData);
      } catch (error) {
        return badRequest(
          reply,
          error instanceof Error ? error.message : "Merchant catalog cannot accept sold item",
        );
      }
      const changedAt = nextRevisionTimestamp(
        [actor.updatedAt, merchant.updatedAt, item.updatedAt].sort().at(-1)!,
      );
      actor.data = { ...actor.data, currency: dnd5eCurrencyAdd(actor.data.currency, totalCopper) };
      actor.updatedAt = changedAt;
      merchant.data = { ...merchant.data, [DND5E_MERCHANT_DATA_KEY]: nextMerchantData };
      merchant.updatedAt = changedAt;
      item.data = { ...nextItem.data, ...(metadata.quantity - quantity === 0 ? { equipped: false } : {}) };
      item.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: actor.campaignId,
        action: "dnd.merchantSale",
        targetType: "item",
        targetId: item.id,
        before: { quantity: metadata.quantity },
        after: {
          actorId: actor.id,
          merchantId: merchant.id,
          quantity: metadata.quantity - quantity,
          soldQuantity: quantity,
          totalGp: totalCopper / 100,
        },
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: merchant.id,
          payload: merchant,
        }),
      );
      broadcast(
        createEvent({
          campaignId: actor.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: item.id,
          payload: item,
        }),
      );
      const visibleActor = actorPayloadForUser(store, userId, actor);
      return {
        actor: visibleActor,
        merchant: itemPayloadForUser(store, userId, merchant),
        item: itemPayloadForUser(store, userId, item),
        sale: { quantity, unitPriceGp, totalPriceGp: totalCopper / 100, currency: visibleActor.data.currency },
        warnings: [
          ...(!merchantData.currency
            ? ["Merchant liquidity is manual; actor proceeds were still credited"]
            : []),
          ...(baseCostGp === 0 && catalogEntry?.sellPriceGp === undefined
            ? ["No item cost was available, so this sale used a zero GP manual price"]
            : []),
        ],
      };
    },
  );
}
