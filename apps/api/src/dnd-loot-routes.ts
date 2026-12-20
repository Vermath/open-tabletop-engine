import {
  canCampaign,
  canUpdateActorForUser,
  actorPayloadForUser,
  itemAudienceChange,
  itemPayloadForUser,
} from "./campaign-record-access.js";
import { normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createTimestamped,
  type Combat,
  type CombatReward,
  type Item,
  type Dnd5eInventoryMetadata,
  type Dnd5eLootData,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  DND5E_INVENTORY_METADATA_KEY,
  DND5E_LOOT_DATA_KEY,
  dnd5eInventoryAssertGraph,
  dnd5eInventoryItemsForOwner,
  dnd5eInventoryOwner,
  dnd5eInventoryWithOwner,
  dnd5eLootData,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import type { StateStore } from "./store.js";
import type {
  DndCombatLootCreateBody,
  DndLootAssignmentBody,
  DndLootClaimBody,
} from "./dnd-inventory-route-types.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import {
  activeInventoryUser,
  dndInventoryActor,
  requireInventoryRevision,
  campaignDndPartyStash,
  dndLootItemDrafts,
} from "./dnd-inventory.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";

interface LootRoutes extends Pick<
  ContentRouteDependencies,
  "store" | "broadcast" | "requireUser" | "requireCampaignActiveOrganization"
> {
  combatPayloadForUser(store: StateStore, userId: string, combat: Combat): Combat;
}

export function registerDndLootRoutes(app: FastifyInstance, dependencies: LootRoutes) {
  const { store, broadcast, combatPayloadForUser } = dependencies;

  function resolveStashLoot({ itemId, campaignId }: { itemId: string; campaignId: string }) {
    const item = store.state.items.find(
      (candidate) => candidate.id === itemId && candidate.campaignId === campaignId,
    );
    const loot = item && dnd5eLootData(item);
    const owner = item && dnd5eInventoryOwner(item);
    const stash =
      owner?.kind === "party_stash" ? campaignDndPartyStash(store, campaignId, owner.stashId) : undefined;
    return { item, loot, stash };
  }

  app.post<{ Params: { combatId: string }; Body: DndCombatLootCreateBody }>(
    "/api/v1/combats/:combatId/dnd/loot",
    async (request, reply) => {
      const combat = store.state.combats.find((candidate) => candidate.id === request.params.combatId);
      if (!combat) return notFound(reply, "Combat not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, combat.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canCampaign(store, userId, combat.campaignId, "combat.manage"))
        return forbidden(reply, "Missing permission: combat.manage");
      if (!canCampaign(store, userId, combat.campaignId, "campaign.update"))
        return forbidden(reply, "Missing permission: campaign.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Recording combat loot requires an Idempotency-Key header");
      const stashId = normalizeNonEmptyString(request.body?.stashId);
      const stash = campaignDndPartyStash(store, combat.campaignId, stashId);
      if (!stash) return notFound(reply, "Party stash not found");
      const combatRevision = requireExpectedRevision(reply, {
        resourceType: "combat",
        resourceId: combat.id,
        currentUpdatedAt: combat.updatedAt,
        expectedUpdatedAt: request.body?.expectedUpdatedAt,
        current: combatPayloadForUser(store, userId, combat),
        label: "Combat",
      });
      if (combatRevision !== true) return combatRevision;
      const stashRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, stash),
        request.body?.expectedStashUpdatedAt,
        "Party stash",
      );
      if (stashRevision !== true) return stashRevision;
      const drafts = dndLootItemDrafts(store, combat.campaignId, request.body?.items);
      if (!drafts.ok) return badRequest(reply, drafts.error);
      const note =
        request.body?.note === undefined
          ? undefined
          : typeof request.body.note === "string" && request.body.note.trim().length <= 500
            ? request.body.note.trim() || undefined
            : null;
      if (note === null) return badRequest(reply, "note must be a string of 500 characters or fewer");
      const reward: CombatReward = createTimestamped("rwd", {
        campaignId: combat.campaignId,
        combatId: combat.id,
        awardedByUserId: userId,
        recipientActorIds: [],
        totalXp: 0,
        xpPerActor: 0,
        unallocatedXp: 0,
        totalGp: 0,
        gpPerActor: 0,
        unallocatedGp: 0,
        loot: drafts.value.map((draft) => draft.name),
        ...(note ? { note } : {}),
      });
      const changedAt = nextRevisionTimestamp([combat.updatedAt, stash.updatedAt].sort().at(-1)!);
      const lootItems = drafts.value.map((draft) => {
        const item = createTimestamped("itm", {
          campaignId: combat.campaignId,
          systemId: DND_5E_SRD_SYSTEM_ID,
          type: draft.type,
          name: draft.name,
          data: {
            ...draft.data,
            quantity: draft.quantity,
            weightLb: draft.weightLb,
            [DND5E_INVENTORY_METADATA_KEY]: {
              version: 1,
              quantity: draft.quantity,
              weightLb: draft.weightLb,
              storage: { kind: "party_stash", stashId: stash.id },
              ...(draft.containerCapacityLb !== undefined
                ? { container: { capacityLb: draft.containerCapacityLb } }
                : {}),
            } satisfies Dnd5eInventoryMetadata,
            [DND5E_LOOT_DATA_KEY]: {
              version: 1,
              combatId: combat.id,
              rewardId: reward.id,
              status: "available",
            } satisfies Dnd5eLootData,
          },
        }) satisfies Item;
        item.updatedAt = changedAt;
        return item;
      });
      try {
        dnd5eInventoryAssertGraph([
          ...dnd5eInventoryItemsForOwner(store.state.items, { kind: "party_stash", stashId: stash.id }),
          ...lootItems,
        ]);
      } catch (error) {
        return badRequest(
          reply,
          error instanceof Error ? error.message : "Loot would make the party stash invalid",
        );
      }
      reward.lootItemIds = lootItems.map((item) => item.id);
      reward.updatedAt = changedAt;
      combat.rewards = [...(combat.rewards ?? []), reward];
      combat.updatedAt = changedAt;
      stash.updatedAt = changedAt;
      store.state.items.push(...lootItems);
      appendServerAuditLog(store, userId, {
        campaignId: combat.campaignId,
        action: "dnd.combatLootRecorded",
        targetType: "combat",
        targetId: combat.id,
        before: { updatedAt: combatRevision },
        after: {
          updatedAt: changedAt,
          rewardId: reward.id,
          stashId: stash.id,
          lootItemIds: reward.lootItemIds,
        },
      });
      store.save();
      broadcast(
        createEvent({
          campaignId: combat.campaignId,
          type: "combat.turnChanged",
          actorUserId: userId,
          targetId: combat.id,
          payload: combat,
        }),
      );
      broadcast(
        createEvent({
          campaignId: combat.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: stash.id,
          payload: stash,
        }),
      );
      for (const item of lootItems)
        broadcast(
          createEvent({
            campaignId: combat.campaignId,
            type: "item.created",
            actorUserId: userId,
            targetId: item.id,
            payload: item,
          }),
        );
      return reply
        .code(201)
        .send({ combat: combatPayloadForUser(store, userId, combat), partyStash: stash, reward, lootItems });
    },
  );

  app.post<{ Params: { campaignId: string; itemId: string }; Body: DndLootClaimBody }>(
    "/api/v1/campaigns/:campaignId/dnd/loot/:itemId/claim",
    async (request, reply) => {
      const { item, loot, stash } = resolveStashLoot(request.params);
      const actorId = normalizeNonEmptyString(request.body?.actorId);
      const actor = dndInventoryActor(store, request.params.campaignId, actorId);
      if (!item || !loot || !stash || !actor)
        return notFound(reply, "Available loot item, party stash, or actor not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, item.campaignId);
      if (typeof userId !== "string") return userId;
      if (!canCampaign(store, userId, item.campaignId, "actor.read"))
        return forbidden(reply, "Missing permission: actor.read");
      if (!canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Missing permission: actor.update");
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Claiming loot requires an Idempotency-Key header");
      if (loot.status !== "available")
        return conflict(
          reply,
          loot.status === "claimed" ? "Loot is already claimed" : "Loot is already assigned",
        );
      const itemRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, item),
        request.body?.expectedUpdatedAt,
        "Loot item",
      );
      if (itemRevision !== true) return itemRevision;
      const stashRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, stash),
        request.body?.expectedStashUpdatedAt,
        "Party stash",
      );
      if (stashRevision !== true) return stashRevision;
      const actorRevision = requireInventoryRevision(
        reply,
        "actor",
        actorPayloadForUser(store, userId, actor),
        request.body?.expectedActorUpdatedAt,
        "Actor",
      );
      if (actorRevision !== true) return actorRevision;
      const changedAt = nextRevisionTimestamp(
        [item.updatedAt, stash.updatedAt, actor.updatedAt].sort().at(-1)!,
      );
      const nextLoot: Dnd5eLootData = {
        ...loot,
        status: "claimed",
        claimedByUserId: userId,
        claimedForActorId: actor.id,
      };
      item.data = { ...item.data, [DND5E_LOOT_DATA_KEY]: nextLoot };
      item.updatedAt = changedAt;
      stash.updatedAt = changedAt;
      actor.updatedAt = changedAt;
      appendServerAuditLog(store, userId, {
        campaignId: item.campaignId,
        action: "dnd.lootClaimed",
        targetType: "item",
        targetId: item.id,
        before: { status: loot.status },
        after: { status: nextLoot.status, actorId: actor.id },
      });
      store.save();
      broadcastActorUpdated(broadcast, actor);
      broadcast(
        createEvent({
          campaignId: item.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: stash.id,
          payload: stash,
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
      return { item, partyStash: stash, actor: actorPayloadForUser(store, userId, actor), claim: nextLoot };
    },
  );

  app.post<{ Params: { campaignId: string; itemId: string }; Body: DndLootAssignmentBody }>(
    "/api/v1/campaigns/:campaignId/dnd/loot/:itemId/assignment",
    async (request, reply) => {
      const { item, loot, stash } = resolveStashLoot(request.params);
      if (!item || !loot || !stash) return notFound(reply, "Claimed loot item or party stash not found");
      const userId = activeInventoryUser(dependencies, reply, request.headers, item.campaignId);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Assigning or releasing loot requires an Idempotency-Key header");
      const action = request.body?.action;
      if (action !== "assign" && action !== "release")
        return badRequest(reply, "action must be assign or release");
      const canManage =
        canCampaign(store, userId, item.campaignId, "campaign.update") &&
        canCampaign(store, userId, item.campaignId, "combat.manage");
      if (action === "assign" && !canManage)
        return forbidden(reply, "Missing permissions: campaign.update and combat.manage");
      if (action === "release" && !canManage && loot.claimedByUserId !== userId)
        return forbidden(reply, "Only the claimant or a campaign manager can release this claim");
      const itemRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, item),
        request.body?.expectedUpdatedAt,
        "Loot item",
      );
      if (itemRevision !== true) return itemRevision;
      const stashRevision = requireInventoryRevision(
        reply,
        "item",
        itemPayloadForUser(store, userId, stash),
        request.body?.expectedStashUpdatedAt,
        "Party stash",
      );
      if (stashRevision !== true) return stashRevision;
      const actorId =
        action === "assign" ? normalizeNonEmptyString(request.body?.actorId) : loot.claimedForActorId;
      const actor = dndInventoryActor(store, item.campaignId, actorId);
      if (!actor) return notFound(reply, "Loot destination actor not found");
      if (action === "assign" && !canUpdateActorForUser(store, userId, actor))
        return forbidden(reply, "Missing permission: actor.update");
      const actorRevision = requireInventoryRevision(
        reply,
        "actor",
        actorPayloadForUser(store, userId, actor),
        request.body?.expectedActorUpdatedAt,
        "Actor",
      );
      if (actorRevision !== true) return actorRevision;
      if (action === "assign" && loot.status === "assigned") return conflict(reply, "Loot is already assigned");
      if (action === "release" && loot.status !== "claimed")
        return conflict(reply, "Only a claimed loot item can be released");
      let audienceChange: ReturnType<typeof itemAudienceChange>;
      const changedAt = nextRevisionTimestamp(
        [item.updatedAt, stash.updatedAt, actor.updatedAt].sort().at(-1)!,
      );
      if (action === "assign") {
        const nextLoot: Dnd5eLootData = {
          ...loot,
          status: "assigned",
          assignedByUserId: userId,
          assignedToActorId: actor.id,
          assignedAt: changedAt,
        };
        const moved = dnd5eInventoryWithOwner(
          item,
          { kind: "actor", actorId: actor.id },
          { clearParent: true },
        );
        audienceChange = itemAudienceChange(store, item, moved);
        item.actorId = moved.actorId;
        item.data = { ...moved.data, [DND5E_LOOT_DATA_KEY]: nextLoot };
        appendServerAuditLog(store, userId, {
          campaignId: item.campaignId,
          action: "dnd.lootAssigned",
          targetType: "item",
          targetId: item.id,
          before: { status: loot.status, claimedForActorId: loot.claimedForActorId },
          after: { status: nextLoot.status, actorId: actor.id },
        });
      } else {
        const nextLoot: Dnd5eLootData = {
          version: 1,
          combatId: loot.combatId,
          rewardId: loot.rewardId,
          status: "available",
        };
        item.data = { ...item.data, [DND5E_LOOT_DATA_KEY]: nextLoot };
        appendServerAuditLog(store, userId, {
          campaignId: item.campaignId,
          action: "dnd.lootClaimReleased",
          targetType: "item",
          targetId: item.id,
          before: { status: loot.status, actorId: actor.id },
          after: { status: nextLoot.status },
        });
      }
      item.updatedAt = changedAt;
      stash.updatedAt = changedAt;
      actor.updatedAt = changedAt;
      store.save();
      broadcastActorUpdated(broadcast, actor);
      broadcast(
        createEvent({
          campaignId: item.campaignId,
          type: "item.updated",
          actorUserId: userId,
          targetId: stash.id,
          payload: stash,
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
        audienceChange,
      );
      return {
        item,
        partyStash: stash,
        actor: actorPayloadForUser(store, userId, actor),
        loot: dnd5eLootData(item),
      };
    },
  );
}
