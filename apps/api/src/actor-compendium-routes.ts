import {
  campaignCompendiumEntry,
  isGenericFantasyCompendiumCatalogEntry,
  compendiumConflictChoice,
  currentCompendiumEntry,
  withActorConditionProvenance,
  compendiumItemData,
} from "./campaign-compendium.js";
import { UnsupportedSystemCapabilityError, removeSystemCondition } from "./system-catalog.js";
import { canCampaign } from "./campaign-record-access.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { badRequest, notFound, conflict } from "./route-errors.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createTimestamped, type Actor, type Item, type CompendiumCatalogEntry, type CompendiumConflict, type CompendiumConflictChoice,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, dnd5eAmmunitionBundle, dnd5eGearStack, dnd5eInventoryApplyPatch,
  dnd5eInventoryAssertGraph, dnd5eInventoryItemsForOwner, dnd5eInventoryMetadata, dnd5eSrdEquipmentPurchase
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply } from "fastify";
import { isBundledSystem } from "./registries.js";
import type { StateStore } from "./store.js";
import {
  type ActorEditRoutes,
  type SystemActorParams,
  type ActorEditor,
  requireSystemActorEditor,
  staleActorRevision,
  actorChangePayload,
  prepareActorCondition,
  saveActorChange,
} from "./system-actor-changes.js";

interface EntryRequest {
  entryId?: string;
  expectedUpdatedAt?: unknown;
  conflictChoice?: unknown;
}

function compendiumConflictResponse(reply: FastifyReply, conflictState: CompendiumConflict, entry: CompendiumCatalogEntry): FastifyReply {
  return reply
    .code(409)
    .send({
      error: "conflict",
      code: "compendium_conflict",
      message:
        conflictState.kind === "exact_duplicate"
          ? `${entry.name} at content version ${conflictState.requestedVersion} is already present. Choose how to resolve the exact duplicate.`
          : `${entry.name} conflicts with a different imported content version. Choose whether to keep or replace the existing entry.`,
      conflict: conflictState,
      entry,
    });
}

function reviewCompendiumChange(
  store: StateStore,
  reply: FastifyReply,
  editor: ActorEditor,
  revision: unknown,
  choice: unknown,
): { requestedChoice?: CompendiumConflictChoice } | { response: FastifyReply } {
  const expectedUpdatedAt = normalizeNonEmptyString(revision);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt)))
    return { response: badRequest(reply, "expectedUpdatedAt must be a valid date-time") };
  if (expectedUpdatedAt !== editor.actor.updatedAt) return { response: staleActorRevision(store, reply, editor, expectedUpdatedAt) };
  const requestedChoice = compendiumConflictChoice(choice);
  if (choice !== undefined && !requestedChoice) return { response: badRequest(reply, "Unknown compendium conflictChoice") };
  return { requestedChoice };
}

function entryForEditor(store: StateStore, { actor, userId }: ActorEditor, entryId?: string) {
  return campaignCompendiumEntry(
    store,
    actor.campaignId,
    actor.systemId,
    entryId ?? "",
    canCampaign(store, userId, actor.campaignId, "campaign.update"),
  );
}

function reviewExistingEntry(
  store: StateStore,
  reply: FastifyReply,
  actor: Actor,
  entry: CompendiumCatalogEntry,
  operation: "attach" | "purchase",
  requestedChoice?: CompendiumConflictChoice,
) {
  const current = currentCompendiumEntry(store, actor, entry, operation);
  const conflict = current.entryConflict;
  if (conflict && (!requestedChoice || !conflict.choices.includes(requestedChoice))) {
    return { response: compendiumConflictResponse(reply, conflict, entry) };
  }
  if (!conflict && requestedChoice) {
    return { response: badRequest(reply, "conflictChoice is only valid when resolving an existing compendium entry") };
  }
  return current;
}

function applyCompendiumItem(
  store: StateStore,
  actor: Actor,
  entry: CompendiumCatalogEntry,
  existingItem: Item | undefined,
  changedAt: string,
  overrides?: { quantity: number; purchasedForGp: number },
): Item | { error: string } {
  let data = compendiumItemData(entry, existingItem, overrides, actor);
  const { type, name } = entry;
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
    const bundle = dnd5eAmmunitionBundle(entry.data);
    const quantity = overrides?.quantity ?? (existingItem ? dnd5eInventoryMetadata(existingItem).quantity : bundle);
    if (quantity > 999_999) return { error: "This purchase would exceed the maximum stack size" };
    if (bundle > 1) data = dnd5eGearStack(data, quantity, "items");
    if (existingItem?.data.dnd5eInventory) {
      // Preserve a live stack's container, links and spent-shot tally when restocking.
      try {
        const updated = dnd5eInventoryApplyPatch({
          ...existingItem, type, name, data: { ...data, dnd5eInventory: existingItem.data.dnd5eInventory }
        }, { quantity });
        const owned = dnd5eInventoryItemsForOwner(store.state.items, { kind: "actor", actorId: actor.id });
        dnd5eInventoryAssertGraph(owned.map((item) => item.id === existingItem.id ? updated : item));
        data = updated.data;
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Cannot restock this item" };
      }
    }
  }
  if (existingItem) {
    existingItem.type = type;
    existingItem.name = name;
    existingItem.data = data;
    existingItem.updatedAt = changedAt;
    return existingItem;
  }
  const item = createTimestamped("itm", { campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id, type, name, data });
  store.state.items.push(item);
  return item;
}

export function registerActorCompendiumRoutes(app: FastifyInstance, dependencies: ActorEditRoutes) {
  const { store } = dependencies;
  app.post<{ Params: SystemActorParams; Body: EntryRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/compendium",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor } = editor;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Adding a compendium entry requires an Idempotency-Key header");
      const body = request.body ?? {};
      const reviewed = reviewCompendiumChange(store, reply, editor, body.expectedUpdatedAt, body.conflictChoice);
      if ("response" in reviewed) return reviewed.response;
      const { requestedChoice } = reviewed;
      const entry = entryForEditor(store, editor, body.entryId);
      if (!entry) return notFound(reply, "Compendium entry not found");
      const current = reviewExistingEntry(store, reply, actor, entry, "attach", requestedChoice);
      if ("response" in current) return current.response;
      const { existingItem, entryConflict } = current;
      if (entryConflict && requestedChoice === "keep_existing") {
        return { entry, resolution: "kept_existing", ...actorChangePayload(store, editor, existingItem) };
      }
      const reviewedUpdatedAt = actor.updatedAt;
      const changedAt = nextRevisionTimestamp(actor.updatedAt);
      if (entry.type === "condition") {
        const conditionActor = entryConflict ? { ...actor, data: removeSystemCondition(actor, entry.id) } : actor;
        const prepared = prepareActorCondition(store, conditionActor, entry.id, changedAt);
        if ("error" in prepared) return badRequest(reply, prepared.error);
        actor.data = withActorConditionProvenance(prepared.data, entry);
        actor.updatedAt = changedAt;
        saveActorChange(dependencies, editor, {
          action: entryConflict ? "actor.compendiumConditionReplaced" : "actor.compendiumConditionAdded",
          before: { updatedAt: reviewedUpdatedAt },
          after: { updatedAt: changedAt, entryId: entry.id, contentVersion: entry.provenance.contentVersion },
        });
        return { entry, resolution: entryConflict ? "replaced_existing" : "added", ...actorChangePayload(store, editor) };
      }
      const item = applyCompendiumItem(store, actor, entry, existingItem, changedAt);
      if ("error" in item) return conflict(reply, editor.privateDataVisible ? item.error : "Inventory needs review");
      actor.updatedAt = changedAt;
      saveActorChange(
        dependencies,
        editor,
        {
          action: existingItem ? "actor.compendiumItemReplaced" : "actor.compendiumItemAdded",
          before: existingItem ? { updatedAt: reviewedUpdatedAt, contentVersion: entryConflict?.existingVersion } : undefined,
          after: { actorId: actor.id, entryId: entry.id, contentVersion: entry.provenance.contentVersion, updatedAt: item.updatedAt },
        },
        { item, event: existingItem ? "item.updated" : "item.created" },
      );
      return { entry, resolution: existingItem ? "replaced_existing" : "added", ...actorChangePayload(store, editor, item) };
    },
  );

  app.post<{ Params: SystemActorParams; Body: EntryRequest & { quantity?: number } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/purchase",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor, privateDataVisible } = editor;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Purchasing compendium equipment requires an Idempotency-Key header");
      const body = request.body ?? {};
      const reviewed = reviewCompendiumChange(store, reply, editor, body.expectedUpdatedAt, body.conflictChoice);
      if ("response" in reviewed) return reviewed.response;
      const { requestedChoice } = reviewed;
      if (!isBundledSystem(request.params.systemId)) throw new UnsupportedSystemCapabilityError(request.params.systemId, "compendium");
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Equipment purchasing is only available for D&D 5.5e SRD actors");
      const entry = entryForEditor(store, editor, body.entryId);
      if (!entry) return notFound(reply, "Compendium entry not found");
      if (!isGenericFantasyCompendiumCatalogEntry(entry))
        return badRequest(reply, "Compendium entry is not compatible with D&D equipment purchasing");
      const current = reviewExistingEntry(store, reply, actor, entry, "purchase", requestedChoice);
      if ("response" in current) return current.response;
      const { existingItem, entryConflict } = current;
      if (entryConflict && requestedChoice === "keep_existing" && existingItem) {
        const unitCostGp = typeof entry.data.costGp === "number" && Number.isFinite(entry.data.costGp) ? entry.data.costGp : 0;
        return {
          entry,
          resolution: "kept_existing",
          purchase: {
            systemId: actor.systemId,
            actorId: actor.id,
            entryId: entry.id,
            quantity: 0,
            unitCostGp,
            totalCostGp: 0,
            keptExisting: true,
            ...(privateDataVisible && isRecord(actor.data.currency) ? { currency: cloneRecord(actor.data.currency) } : {}),
          },
          ...actorChangePayload(store, editor, existingItem),
        };
      }
      let purchase: ReturnType<typeof dnd5eSrdEquipmentPurchase>;
      try {
        purchase = dnd5eSrdEquipmentPurchase(actor, entry, body.quantity);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Equipment purchase failed";
        const privateMessage = privateDataVisible
          ? message
          : message.startsWith("Insufficient currency")
            ? "Insufficient currency"
            : "Equipment purchase failed";
        return message.startsWith("Insufficient currency") ? conflict(reply, privateMessage) : badRequest(reply, privateMessage);
      }
      const reviewedUpdatedAt = actor.updatedAt;
      const changedAt = nextRevisionTimestamp(actor.updatedAt);
      const currentQuantity = existingItem ? dnd5eInventoryMetadata(existingItem).quantity : 0;
      const currentPurchasedForGp =
        existingItem && typeof existingItem.data.purchasedForGp === "number" && Number.isFinite(existingItem.data.purchasedForGp)
          ? Math.max(0, existingItem.data.purchasedForGp)
          : 0;
      const replace = requestedChoice === "replace_existing";
      const item = applyCompendiumItem(store, actor, entry, existingItem, changedAt, {
        quantity: (replace ? 0 : currentQuantity) + purchase.quantity * dnd5eAmmunitionBundle(entry.data),
        purchasedForGp: (replace ? 0 : currentPurchasedForGp) + purchase.totalCostGp,
      });
      if ("error" in item) return conflict(reply, privateDataVisible ? item.error : "Inventory needs review");
      actor.data = purchase.data;
      actor.updatedAt = changedAt;
      saveActorChange(
        dependencies,
        editor,
        {
          action: existingItem
            ? replace
              ? "actor.compendiumEquipmentReplaced"
              : "actor.compendiumEquipmentMerged"
            : "actor.compendiumEquipmentPurchased",
          before: { actorUpdatedAt: reviewedUpdatedAt, quantity: currentQuantity, contentVersion: entryConflict?.existingVersion },
          after: {
            actorUpdatedAt: changedAt,
            entryId: entry.id,
            quantity: item.data.quantity,
            totalCostGp: purchase.totalCostGp,
            contentVersion: entry.provenance.contentVersion,
          },
        },
        { item, event: existingItem ? "item.updated" : "item.created" },
      );
      return {
        entry,
        resolution: existingItem ? (replace ? "replaced_existing" : "merged_existing") : "purchased",
        purchase: privateDataVisible
          ? { ...purchase, itemData: cloneRecord(item.data) }
          : {
              systemId: purchase.systemId,
              actorId: purchase.actorId,
              entryId: purchase.entryId,
              quantity: purchase.quantity,
              unitCostGp: purchase.unitCostGp,
              totalCostGp: purchase.totalCostGp,
            },
        ...actorChangePayload(store, editor, item),
      };
    },
  );
}
