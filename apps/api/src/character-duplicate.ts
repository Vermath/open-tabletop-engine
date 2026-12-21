import type { CharacterDuplicatePreview } from "@open-tabletop/api-contracts";
import { createEvent, createId, createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, DND5E_INVENTORY_METADATA_KEY, DND5E_LOOT_DATA_KEY, DND5E_MERCHANT_ITEM_TYPE,
  DND5E_PARTY_STASH_ITEM_TYPE, dnd5eInventoryGraphIssues, readDndControlledCreature,
} from "@open-tabletop/system-sdk";
import { actorItems } from "./campaign-record-access.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { characterRevision } from "./character-history.js";
import { DND_CHARACTER_REVIEW_DATA_KEY } from "./dnd-character-review.js";
import { isRecord } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export function previewCharacterDuplicate(store: StateStore, actor: Actor) {
  const items = actorItems(store, actor);
  if (items.some((item) => item.systemId !== actor.systemId)) {
    return { error: "Resolve inventory from other systems before copying this character." };
  }
  const warnings: string[] = [];
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
    if (readDndControlledCreature(actor)?.status === "active") return { error: "End the active transformation or summon before copying." };
    if (items.some((item) => item.type === DND5E_MERCHANT_ITEM_TYPE || item.type === DND5E_PARTY_STASH_ITEM_TYPE)
      || dnd5eInventoryGraphIssues(items).length) return { error: "Resolve the inventory links on the original sheet before copying." };
    warnings.push("Check Armor Class and attunement. GM rulings, character approval and roll receipts stay with the original.");
  }
  if (actor.imageAssetId) warnings.push("Both portraits use the same image file.");
  const preview: CharacterDuplicatePreview = {
    actorId: actor.id, sourceName: actor.name, expectedUpdatedAt: actor.updatedAt, reviewHash: characterRevision(actor, items),
    itemCount: items.length, warnings,
  };
  return { preview, items };
}

function copyData(actor: Actor, ids: Map<string, string>) {
  const data = structuredClone(actor.data);
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return data;
  // The new sheet is independent of any transformations, effects, decisions
  // or active combat on the source. Preserve explicit class and item choices.
  const rules = isRecord(data.rulesEngine) ? data.rulesEngine : {};
  const attuned = Array.isArray(data.attunedItemIds) && data.attunedItemIds.length ? data.attunedItemIds : rules.attunedItemIds;
  for (const key of [DND_CHARACTER_REVIEW_DATA_KEY, "dnd5eControlledCreature", "rulesEngine", "combatState", "activeEffects",
    "effects", "concentration", "deathSaves", "lifeState", "defeated", "temporaryHp", "temporaryHitPoints", "tempHp",
    "armorClass", "armorClassIntent", "armorClassReview", "attunement", "attunedItemIds", "heroicInspiration"]) delete data[key];
  if (Array.isArray(attuned)) {
    data.attunedItemIds = attuned.flatMap((id) => typeof id === "string" && ids.has(id) ? [ids.get(id)!] : []);
  }
  data.conditions = [];
  const origin = data.dnd5eCharacterCreation;
  if (isRecord(origin) && isRecord(origin.options) && origin.options.scoreRoll) {
    // Retain the assigned scores without claiming a new player rolled them.
    delete origin.options.scoreRoll;
    origin.options.abilityScoreMethod = "manual";
  }
  return data;
}

function itemData(item: Item, ids: Map<string, string>) {
  const data = structuredClone(item.data);
  if (item.systemId !== DND_5E_SRD_SYSTEM_ID) return data;
  delete data[DND5E_LOOT_DATA_KEY];
  delete data.dnd5eTransformationSuppressedBy;
  const inventory = data[DND5E_INVENTORY_METADATA_KEY];
  if (isRecord(inventory)) {
    delete inventory.storage;
    delete inventory.ammunitionSpent;
    for (const field of ["parentItemId", "ammunitionSourceItemId"]) {
      const original = inventory[field];
      if (typeof original === "string" && ids.has(original)) inventory[field] = ids.get(original);
      else delete inventory[field];
    }
  }
  return data;
}

/** Rebuild top-level records explicitly. No owner, claim, access grants or transfer history follows a copy. */
export function duplicateCharacter(
  { store, broadcast }: AuthenticatedCampaignRoutes, userId: string, source: Actor, originalItems: Item[], id: string, name: string,
) {
  const { campaignId, systemId } = source;
  const ids = new Map(originalItems.map((item) => [item.id, createId("itm")]));
  const actor: Actor = createTimestamped("act", {
    id, campaignId, systemId, ownerUserId: userId, worldId: source.worldId, imageAssetId: source.imageAssetId,
    type: "character", name, permissions: {}, data: copyData(source, ids),
  });
  const items: Item[] = originalItems.map((item) => createTimestamped("itm", {
    id: ids.get(item.id)!, campaignId, systemId, worldId: item.worldId, actorId: id,
    type: item.type, name: item.name, data: itemData(item, ids),
  }));
  store.state.actors.push(actor);
  store.state.items.push(...items);
  appendServerAuditLog(store, userId, {
    campaignId, action: "actor.duplicate", targetType: "actor", targetId: id,
    before: { actorId: source.id, actorUpdatedAt: source.updatedAt },
    after: { ownerUserId: userId, itemCount: items.length, actorUpdatedAt: actor.updatedAt },
  });
  store.save();
  broadcast(createEvent({ campaignId, type: "actor.created", actorUserId: userId, targetId: id, payload: actor }));
  for (const item of items) broadcast(createEvent({ campaignId, type: "item.created", actorUserId: userId, targetId: item.id, payload: item }));
  return { actorId: id, updatedAt: actor.updatedAt, itemCount: items.length };
}
