import {
  createTimestamped, type CombatReward, type Dnd5eInventoryMetadata, type Dnd5eLootData, type Item,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, DND5E_INVENTORY_METADATA_KEY, DND5E_LOOT_DATA_KEY,
  DND5E_PARTY_STASH_DATA_KEY, DND5E_PARTY_STASH_ITEM_TYPE, dnd5eCurrencyFromCopper,
} from "@open-tabletop/system-sdk";

interface TreasureDraft {
  name: string;
  type: string;
  data: Record<string, unknown>;
  quantity: number;
  weightLb: number;
  containerCapacityLb?: number;
}
type Destination = { actorId: string } | { stashId: string };

export function treasureStack(reward: CombatReward, draft: TreasureDraft, destination: Destination, updatedAt: string): Item {
  const storage = "stashId" in destination ? { storage: { kind: "party_stash" as const, stashId: destination.stashId } } : {};
  const assignment = "actorId" in destination ? {
    status: "assigned" as const, assignedAt: updatedAt, assignedByUserId: reward.awardedByUserId, assignedToActorId: destination.actorId,
  } : { status: "available" as const };
  const item = createTimestamped("itm", {
    campaignId: reward.campaignId, systemId: DND_5E_SRD_SYSTEM_ID, type: draft.type, name: draft.name,
    ...("actorId" in destination && { actorId: destination.actorId }),
    data: {
      ...draft.data, quantity: draft.quantity, weightLb: draft.weightLb,
      [DND5E_INVENTORY_METADATA_KEY]: {
        version: 1, quantity: draft.quantity, weightLb: draft.weightLb, ...storage,
        ...(draft.containerCapacityLb !== undefined && { container: { capacityLb: draft.containerCapacityLb } }),
      } satisfies Dnd5eInventoryMetadata,
      [DND5E_LOOT_DATA_KEY]: {
        version: 1, combatId: reward.combatId, rewardId: reward.id, ...assignment,
      } satisfies Dnd5eLootData,
    },
  }) satisfies Item;
  item.updatedAt = updatedAt;
  return item;
}

export function newPartyStash(campaignId: string): Item {
  const name = "Party Stash";
  return createTimestamped("itm", {
    campaignId, systemId: DND_5E_SRD_SYSTEM_ID, type: DND5E_PARTY_STASH_ITEM_TYPE, name,
    data: { [DND5E_PARTY_STASH_DATA_KEY]: { version: 1, name, currency: dnd5eCurrencyFromCopper(0) } },
  });
}
