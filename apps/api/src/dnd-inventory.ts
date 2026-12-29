import {
  canCampaign,
  canUpdateActorForUser,
  actorPayloadForUser,
  itemPayloadForUser,
  visibleItemsForUser,
} from "./campaign-record-access.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { changeShop, shopOffer } from "./dnd-shop.js";
import { requireExpectedRevision } from "./resource-revision.js";
import type {
  Actor,
  Item,
  Dnd5eInventoryMetadata,
  Dnd5eInventoryOwnerRef,
  Dnd5eMerchantCatalogEntry,
  Dnd5eMerchantData,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  DND5E_INVENTORY_METADATA_KEY,
  DND5E_PARTY_STASH_ITEM_TYPE,
  dnd5eAmmunitionBundle,
  dnd5eAssertMerchantData,
  dnd5eMerchantCatalogPrices,
  dnd5eShopListing,
  dnd5eGearStack,
  dnd5eSrdAttunementPrerequisite,
  dnd5eSrdAttunementState,
  dnd5eSrdItemRequiresAttunement,
  dnd5eCurrencyFromCopper,
  dnd5eCurrencyToCopper,
  dnd5eInventoryItemsForOwner,
  dnd5eInventoryMetadata,
  dnd5eInventorySummary,
  dnd5eLootData,
  dnd5eMerchantData,
  dnd5ePartyStashData,
} from "@open-tabletop/system-sdk";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import type { DndMerchantMutationBody } from "./dnd-inventory-route-types.js";
import { cloneRecord } from "./stable-json.js";
import {
  campaignCompendiumEntry,
  isGenericFantasyCompendiumCatalogEntry,
  compendiumItemData,
} from "./campaign-compendium.js";

export function activeInventoryUser(
  {
    store,
    requireUser,
    requireCampaignActiveOrganization,
  }: Pick<ContentRouteDependencies, "store" | "requireUser" | "requireCampaignActiveOrganization">,
  reply: FastifyReply,
  headers: FastifyRequest["headers"],
  campaignId: string,
): string | FastifyReply {
  const userId = requireUser(store, reply, headers);
  if (typeof userId !== "string") return userId;
  const active = requireCampaignActiveOrganization(store, reply, headers, userId, campaignId);
  return active === true ? userId : active;
}

export function requireInventoryRevision(
  reply: FastifyReply,
  resourceType: "actor" | "item",
  current: Actor | Item,
  expectedUpdatedAt: unknown,
  label: string,
): true | FastifyReply {
  return requireExpectedRevision(reply, {
    resourceType,
    resourceId: current.id,
    currentUpdatedAt: current.updatedAt,
    current,
    expectedUpdatedAt,
    label,
  });
}

export function dndInventoryActor(store: StateStore, campaignId: string, actorId?: string) {
  if (!actorId) return undefined;
  return store.state.actors.find(
    (candidate) =>
      candidate.id === actorId &&
      candidate.campaignId === campaignId &&
      candidate.systemId === DND_5E_SRD_SYSTEM_ID,
  );
}

export function campaignDndMerchant(store: StateStore, campaignId: string, id: string) {
  return store.state.items.find(
    (item) => item.id === id && item.campaignId === campaignId && dnd5eMerchantData(item),
  );
}

export function campaignDndPartyStash(
  store: StateStore,
  campaignId: string,
  stashId?: string,
): Item | undefined {
  return store.state.items.find(
    (item) =>
      item.campaignId === campaignId &&
      item.systemId === DND_5E_SRD_SYSTEM_ID &&
      item.type === DND5E_PARTY_STASH_ITEM_TYPE &&
      (!stashId || item.id === stashId) &&
      Boolean(dnd5ePartyStashData(item)),
  );
}

function campaignDndMerchants(store: StateStore, campaignId: string): Item[] {
  return store.state.items.filter(
    (item) =>
      item.campaignId === campaignId &&
      item.systemId === DND_5E_SRD_SYSTEM_ID &&
      Boolean(dnd5eMerchantData(item)),
  );
}

/** Generic item commands cannot leave dangling container, ammo or attunement records. */
export function dndInventoryDepartureBlocker(store: StateStore, item: Item, actor: Actor | undefined, reassign = false): string | undefined {
  if (item.systemId !== DND_5E_SRD_SYSTEM_ID) return undefined;
  if (actor && dnd5eSrdAttunementState(actor).attunedItemIds.includes(item.id)) return "Unattune this item first";
  const metadata = dnd5eInventoryMetadata(item);
  if (reassign && (metadata.storage || metadata.parentItemId || metadata.ammunitionSourceItemId || metadata.ammunitionSpent)) {
    return "Use an inventory transfer for stored or linked equipment";
  }
  for (const candidate of store.state.items) {
    if (candidate.systemId !== item.systemId || candidate.campaignId !== item.campaignId) continue;
    const links = dnd5eInventoryMetadata(candidate);
    if (links.ammunitionSourceItemId === item.id) return "Unlink this ammunition from its weapons first";
    if (links.parentItemId === item.id || links.storage?.stashId === item.id) return "Empty the container or transfer it with its contents";
  }
  return undefined;
}

export function dndInventoryOwnerRef(value: unknown): Dnd5eInventoryOwnerRef | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "actor") {
    const actorId = normalizeNonEmptyString(value.actorId);
    return actorId ? { kind: "actor", actorId } : undefined;
  }
  if (value.kind === "party_stash") {
    const stashId = normalizeNonEmptyString(value.stashId);
    return stashId ? { kind: "party_stash", stashId } : undefined;
  }
  return undefined;
}

export function dndInventoryOwnerResource(
  store: StateStore,
  campaignId: string,
  owner: Dnd5eInventoryOwnerRef,
): Actor | Item | undefined {
  return owner.kind === "actor"
    ? dndInventoryActor(store, campaignId, owner.actorId)
    : campaignDndPartyStash(store, campaignId, owner.stashId);
}

export function canUpdateDndInventoryOwner(
  store: StateStore,
  userId: string,
  owner: Dnd5eInventoryOwnerRef,
  resource: Actor | Item,
): boolean {
  if (owner.kind === "party_stash") return canCampaign(store, userId, resource.campaignId, "campaign.update");
  return canUpdateActorForUser(store, userId, resource as Actor);
}

export function inventoryOwnerForUser(
  store: StateStore,
  userId: string,
  owner: Dnd5eInventoryOwnerRef,
  resource: Actor | Item,
) {
  return owner.kind === "actor"
    ? actorPayloadForUser(store, userId, resource as Actor)
    : itemPayloadForUser(store, userId, resource as Item);
}

export function dndInventoryOwnerRevisionGuard(
  store: StateStore,
  reply: FastifyReply,
  userId: string,
  owner: Dnd5eInventoryOwnerRef,
  resource: Actor | Item,
  expectedUpdatedAt: unknown,
  label: string,
): true | FastifyReply {
  return requireInventoryRevision(
    reply,
    owner.kind === "actor" ? "actor" : "item",
    inventoryOwnerForUser(store, userId, owner, resource),
    expectedUpdatedAt,
    label,
  );
}

/** The caller resolves and checks private access to the requested actor before listing. */
export function dndInventoryOverview(
  store: StateStore,
  userId: string,
  campaignId: string,
  actor?: Actor,
): Record<string, unknown> {
  const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId);
  const stash = campaignDndPartyStash(store, campaignId);
  const stashData = stash ? dnd5ePartyStashData(stash) : undefined;
  const actorOwner = actor ? ({ kind: "actor", actorId: actor.id } as const) : undefined;
  const stashOwner = stash ? ({ kind: "party_stash", stashId: stash.id } as const) : undefined;
  const items = visibleItemsForUser(store, userId, campaignId);
  const actorItems = actorOwner ? dnd5eInventoryItemsForOwner(items, actorOwner) : [];
  const stashItems = stashOwner ? dnd5eInventoryItemsForOwner(items, stashOwner) : [];
  const manage = canCampaign(store, userId, campaignId, "campaign.update");
  const merchants = campaignDndMerchants(store, campaignId).filter((item) => manage || dnd5eMerchantData(item)?.shop?.open !== false);
  const shopOffers = actor ? merchants.flatMap((merchant) => {
    const shop = dnd5eMerchantData(merchant)?.shop;
    return shop?.open ? [shopOffer(store, userId, actor, merchant.id, shop)] : [];
  }) : [];
  const attunement = actor && dnd5eSrdAttunementState(actor);
  const attunedItems = actorItems.filter((item) => attunement?.attunedItemIds.includes(item.id));
  return {
    campaignId,
    campaignUpdatedAt: campaign?.updatedAt ?? "",
    actorItems,
    ...(actor && actorOwner && attunement
      ? {
          actor: actorPayloadForUser(store, userId, actor),
          actorSummary: dnd5eInventorySummary(actorOwner, actorItems, { actor, activeAttunedItemIds: attunement.activeAttunedItemIds }),
          attunement: {
            limit: attunement.limit,
            activeAttunedItemIds: attunement.activeAttunedItemIds,
            inactiveAttunedItemIds: attunement.inactiveAttunedItemIds,
            ...(attunement.overrideReason ? { overrideReason: attunement.overrideReason } : {}),
            restrictions: actorItems.flatMap((item) => {
              if (!dnd5eSrdItemRequiresAttunement(item) || attunement.attunedItemIds.includes(item.id)) return [];
              const { reason } = dnd5eSrdAttunementPrerequisite(actor, item, attunedItems);
              return reason ? [{ itemId: item.id, reason }] : [];
            }),
          },
        }
      : {}),
    ...(stash
      ? {
          partyStash: stash,
          partyStashItems: stashItems,
          partyStashSummary: dnd5eInventorySummary(stashOwner!, stashItems, {
            capacityLb: stashData?.capacityLb, currency: stashData?.currency,
          }),
        }
      : { partyStashItems: [] }),
    ...(shopOffers.length > 0 && { shopOffers }),
    merchants: merchants.map((item) => itemPayloadForUser(store, userId, item)),
    lootItems: stashItems.filter((item) => Boolean(dnd5eLootData(item))),
    warnings: [
      ...(!stash ? ["The campaign has no party stash yet"] : []),
      ...merchants
        .filter((merchant) => {
          const data = dnd5eMerchantData(merchant);
          return !data?.currency && !data?.shop;
        })
        .map((merchant) => `${merchant.name} uses manual merchant liquidity`),
    ],
  };
}

// Merchants and loot both accept a campaign compendium entry or inline item data.
function itemDraft(store: StateStore, campaignId: string, raw: Record<string, unknown>) {
  const compendiumEntryId = normalizeNonEmptyString(raw.compendiumEntryId);
  const entry = compendiumEntryId
    ? campaignCompendiumEntry(store, campaignId, DND_5E_SRD_SYSTEM_ID, compendiumEntryId, true)
    : undefined;
  if (
    compendiumEntryId &&
    (!entry || !isGenericFantasyCompendiumCatalogEntry(entry) || entry.type === "condition")
  ) {
    return { ok: false as const, compendiumEntryId };
  }
  return {
    ok: true as const,
    compendiumEntryId,
    name: normalizeNonEmptyString(raw.name) ?? entry?.name,
    type: normalizeNonEmptyString(raw.type) ?? entry?.type,
    defaultPrice: typeof entry?.data.costGp === "number" ? entry.data.costGp : undefined,
    data: entry ? compendiumItemData(entry) : cloneRecord(isRecord(raw.data) ? raw.data : {}),
  };
}

function normalizeDndMerchantCatalog(
  store: StateStore,
  campaignId: string,
  value: unknown,
): { ok: true; value: Dnd5eMerchantCatalogEntry[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "catalog must be an array" };
  const catalog: Dnd5eMerchantCatalogEntry[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) return { ok: false, error: "catalog entries must be objects" };
    const draft = itemDraft(store, campaignId, raw);
    if (!draft.ok)
      return { ok: false, error: `Unknown purchasable compendium entry: ${draft.compendiumEntryId}` };
    const { compendiumEntryId, name, type, defaultPrice, data } = draft;
    const id = normalizeNonEmptyString(raw.id) ?? compendiumEntryId;
    // Explicit unit prices and legacy catalogs sell individual shots. Without a
    // custom price, a compendium entry uses the listed price and amount per pack.
    const unitPriceGp = typeof raw.unitPriceGp === "number" ? raw.unitPriceGp : defaultPrice;
    if (compendiumEntryId && dnd5eAmmunitionBundle(data) > 1 &&
        (raw.unitPriceGp === undefined || (isRecord(raw.data) && raw.data.sellByBundle === true))) {
      data.sellByBundle = true;
    }
    const sellPriceGp = typeof raw.sellPriceGp === "number" ? raw.sellPriceGp : undefined;
    const availableQuantity = raw.availableQuantity === undefined ? undefined : Number(raw.availableQuantity);
    if (!id || !name || !type || unitPriceGp === undefined)
      return { ok: false, error: "Each catalog entry needs id, name, type, and unitPriceGp" };
    catalog.push({
      id,
      name,
      type,
      unitPriceGp,
      ...(sellPriceGp !== undefined ? { sellPriceGp } : {}),
      ...(availableQuantity !== undefined ? { availableQuantity } : {}),
      ...(compendiumEntryId ? { compendiumEntryId } : {}),
      data,
    });
  }
  try {
    dnd5eAssertMerchantData({ version: 1, name: "Validation", description: "", buybackRate: 0.5, catalog });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid merchant catalog" };
  }
  return { ok: true, value: catalog.map(dnd5eMerchantCatalogPrices) };
}

export function normalizeDndMerchantMutation(
  store: StateStore,
  campaignId: string,
  body: DndMerchantMutationBody,
  current?: Dnd5eMerchantData,
): { ok: true; value: Dnd5eMerchantData } | { ok: false; error: string } {
  const name = body.name === undefined ? (current?.name ?? "Merchant") : normalizeNonEmptyString(body.name);
  if (!name) return { ok: false, error: "name must be a non-empty string" };
  const description =
    body.description === undefined
      ? (current?.description ?? "")
      : typeof body.description === "string"
        ? body.description.trim()
        : undefined;
  if (description === undefined) return { ok: false, error: "description must be a string" };
  const buybackRate =
    body.buybackRate === undefined
      ? (current?.buybackRate ?? 0.5)
      : typeof body.buybackRate === "number"
        ? body.buybackRate
        : Number.NaN;
  const catalogResult =
    body.catalog === undefined
      ? { ok: true as const, value: current?.catalog ?? [] }
      : normalizeDndMerchantCatalog(store, campaignId, body.catalog);
  if (!catalogResult.ok) return catalogResult;
  const currency =
    body.currency === undefined
      ? current?.currency
      : body.currency === null
        ? undefined
        : isRecord(body.currency)
          ? dnd5eCurrencyFromCopper(dnd5eCurrencyToCopper(body.currency))
          : null;
  if (currency === null) return { ok: false, error: "currency must be an object or null" };
  const shop = changeShop(body.shop, current?.shop);
  if (typeof shop === "string") return { ok: false, error: shop };
  if (shop?.open && current?.shop?.open && (body.catalog !== undefined || body.buybackRate !== undefined))
    return { ok: false, error: "Close the shop before replacing its stock or buyback rate." };
  if (shop?.open && !catalogResult.value.length) return { ok: false, error: "Stock at least one item before opening." };
  if (shop && catalogResult.value.some((entry) => entry.type === "dnd5e-merchant" || entry.type === DND5E_PARTY_STASH_ITEM_TYPE ||
      entry.data.dnd5eMerchant !== undefined || entry.data.dnd5eLoot !== undefined || entry.data.dnd5ePartyStash !== undefined))
    return { ok: false, error: "Shops can only stock individual goods." };
  if (currency && !Number.isSafeInteger(dnd5eCurrencyToCopper(currency))) return { ok: false, error: "Merchant balance is too large." };
  const data: Dnd5eMerchantData = {
    ...(shop && { shop }),
    version: 1,
    name,
    description,
    buybackRate,
    ...(currency ? { currency } : {}),
    catalog: catalogResult.value,
  };
  try {
    dnd5eAssertMerchantData(data);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid merchant" };
  }
  return { ok: true, value: data };
}

export function dndMerchantCatalogItemData(
  merchant: Item,
  entry: Dnd5eMerchantCatalogEntry,
  quantity: number,
  totalCopper: number,
): Record<string, unknown> {
  const stack = dnd5eGearStack(entry.data, quantity, entry.data.sellByBundle === true ? "bundles" : "items");
  return {
    ...stack,
    merchantId: merchant.id,
    merchantCatalogEntryId: entry.id,
    purchasedForGp: totalCopper / 100,
    [DND5E_INVENTORY_METADATA_KEY]: {
      version: 1,
      quantity: stack.quantity,
      weightLb: typeof stack.weightLb === "number" && Number.isFinite(stack.weightLb) && stack.weightLb >= 0 ? stack.weightLb : 0,
    } satisfies Dnd5eInventoryMetadata,
  };
}

export function dndMerchantCatalogEntryForSoldItem(
  merchantItem: Item,
  merchant: Dnd5eMerchantData,
  item: Item,
): Dnd5eMerchantCatalogEntry | undefined {
  return dnd5eShopListing(merchantItem.id, merchant, item);
}

/** Authoritative item definitions determine the unit size even if a sheet label or property changes. */
export function dndSaleUnit(
  store: StateStore,
  item: Item,
  catalogEntry: Dnd5eMerchantCatalogEntry | undefined,
) {
  if (catalogEntry) return catalogEntry.data.sellByBundle === true ? dnd5eAmmunitionBundle(catalogEntry.data) : 1;
  const id = normalizeNonEmptyString(item.data.compendiumId);
  const entry = id ? campaignCompendiumEntry(store, item.campaignId, item.systemId, id, true) : undefined;
  return dnd5eAmmunitionBundle(entry?.data ?? item.data);
}

export function dndLootItemDrafts(
  store: StateStore,
  campaignId: string,
  value: unknown,
):
  | {
      ok: true;
      value: Array<{
        name: string;
        type: string;
        quantity: number;
        weightLb: number;
        containerCapacityLb?: number;
        data: Record<string, unknown>;
      }>;
    }
  | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50)
    return { ok: false, error: "items must contain 1 to 50 loot entries" };
  const drafts = [];
  for (const raw of value) {
    if (!isRecord(raw)) return { ok: false, error: "Loot entries must be objects" };
    const draft = itemDraft(store, campaignId, raw);
    if (!draft.ok) return { ok: false, error: `Unknown loot compendium entry: ${draft.compendiumEntryId}` };
    const { name, data: sourceData } = draft;
    const type = draft.type ?? "gear";
    const quantity = raw.quantity === undefined ? 1 : Number(raw.quantity);
    const weightLb = raw.weightLb === undefined
      ? Number(sourceData.weightLb ?? 0) / dnd5eAmmunitionBundle(sourceData)
      : Number(raw.weightLb);
    const containerCapacityLb =
      raw.containerCapacityLb === undefined
        ? typeof sourceData.capacityLb === "number"
          ? sourceData.capacityLb
          : undefined
        : Number(raw.containerCapacityLb);
    if (!name || name.length > 160) return { ok: false, error: "Loot names must be 1 to 160 characters" };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999_999)
      return { ok: false, error: "Loot quantity must be an integer from 1 to 999999" };
    if (!Number.isFinite(weightLb) || weightLb < 0 || weightLb > 1_000_000)
      return { ok: false, error: "Loot weightLb must be from 0 to 1000000" };
    if (
      containerCapacityLb !== undefined &&
      (!Number.isFinite(containerCapacityLb) || containerCapacityLb <= 0 || containerCapacityLb > 1_000_000)
    )
      return { ok: false, error: "Loot containerCapacityLb must be greater than 0 and no more than 1000000" };
    drafts.push({
      name,
      type,
      quantity,
      weightLb,
      ...(containerCapacityLb !== undefined ? { containerCapacityLb } : {}),
      data: sourceData,
    });
  }
  return { ok: true, value: drafts };
}
