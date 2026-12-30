import {
  createEvent, createTimestamped, type Actor, type DiceRoll, type Dnd5eMerchantData,
  type Dnd5eShoppingLine, type Item,
} from "@open-tabletop/core";
import {
  DND5E_MERCHANT_DATA_KEY, dnd5eAmmunitionCapacity, dnd5eCurrencyAdd, dnd5eCurrencyToCopper,
  dnd5eGearUses, dnd5eInventoryApplyPatch, dnd5eInventoryAssertGraph, dnd5eInventoryItemsForOwner,
  dnd5eInventoryMetadata, dnd5eMerchantData, dnd5eMerchantLinePrice, dnd5eShopPrice,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { actorPayloadForUser, canCampaign, canUpdateActorForUser, itemPayloadForUser } from "./campaign-record-access.js";
import { broadcastActorUpdated, saveCampaignRecord } from "./campaign-record-write.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import {
  activeInventoryUser, campaignDndMerchant, dndInventoryActor, dndMerchantCatalogItemData, requireInventoryRevision,
} from "./dnd-inventory.js";
import type { DndMerchantCommerceBody } from "./dnd-inventory-route-types.js";
import { recordBargain, shopCustomer, shopDiscount, shopOffer, shopStockReceipt } from "./dnd-shop.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";

type Trade = { Params: { campaignId: string; merchantId: string }; Body: DndMerchantCommerceBody };
type Visit = { actor: Actor; merchant: Item; userId: string; data: Dnd5eMerchantData };

function verifyVisit(deps: ContentRouteDependencies, request: FastifyRequest<Trade>, reply: FastifyReply,
  key: string | string[] | undefined, expectedActorUpdatedAt: unknown): Visit | FastifyReply {
  const { store } = deps;
  const { campaignId, merchantId } = request.params;
  const userId = activeInventoryUser(deps, reply, request.headers, campaignId);
  if (typeof userId !== "string") return userId;
  if (!canCampaign(store, userId, campaignId, "actor.read")) return forbidden(reply, "Missing permission: actor.read");
  const merchant = campaignDndMerchant(store, campaignId, merchantId);
  const actor = dndInventoryActor(store, campaignId, normalizeNonEmptyString(request.body?.actorId));
  if (!merchant || !actor) return notFound(reply, "Merchant or D&D actor not found");
  const data = dnd5eMerchantData(merchant)!;
  if (!canUpdateActorForUser(store, userId, actor) || (data.shop && !shopCustomer(store, userId, actor)))
    return forbidden(reply, "Choose a character you control.");
  if (!opaqueHeaderText(key)) return badRequest(reply, "Shopping requires an Idempotency-Key header");
  if (data.shop && (!data.shop.open || !data.shop.dc || !data.shop.attempts)) return conflict(reply, "This shop is closed.");
  const hero = requireInventoryRevision(reply, "actor", actorPayloadForUser(store, userId, actor), expectedActorUpdatedAt, "Actor");
  if (hero !== true) return hero;
  const counter = requireInventoryRevision(reply, "item", itemPayloadForUser(store, userId, merchant),
    request.body?.expectedMerchantUpdatedAt, "Merchant");
  if (counter !== true) return counter;
  return { merchant, actor, userId, data };
}

function basket(value: unknown): Dnd5eShoppingLine[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) return;
  const lines: Dnd5eShoppingLine[] = [];
  const seen = new Set<string>();
  for (const row of value) {
    if (!isRecord(row) || Object.keys(row).some((key) => !["catalogEntryId", "quantity"].includes(key))) return;
    const catalogEntryId = normalizeNonEmptyString(row.catalogEntryId);
    const quantity = row.quantity;
    if (!catalogEntryId || seen.has(catalogEntryId) || typeof quantity !== "number" ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;
    seen.add(catalogEntryId);
    lines.push({ catalogEntryId, quantity });
  }
  return lines;
}

function separate(item: Item) {
  return dnd5eInventoryMetadata(item).container || dnd5eAmmunitionCapacity(item) || dnd5eGearUses(item);
}

/** A single-item purchase and a basket commit through the same quote and inventory plan. */
function checkout({ store, broadcast }: ContentRouteDependencies, reply: FastifyReply,
  { actor, merchant, data, userId }: Visit, lines: Dnd5eShoppingLine[], single: boolean) {
  const campaignId = actor.campaignId;
  const discountPercent = shopDiscount(data.shop, actor, userId);
  const changes = new Map<string, number>();
  const planned: { original?: Item; item: Item; unitCopper: number }[] = [];
  const owned = store.state.items.filter((item) => item.actorId === actor.id && item.campaignId === campaignId);
  let totalCopper = 0;
  try {
    for (const { catalogEntryId, quantity } of lines) {
      const entry = data.catalog.find((candidate) => candidate.id === catalogEntryId);
      if (!entry) return notFound(reply, "Merchant catalog entry not found");
      if (entry.availableQuantity !== undefined && entry.availableQuantity < quantity)
        return conflict(reply, entry.name + " has only " + entry.availableQuantity + " in stock.");
      const unitCopper = dnd5eShopPrice(entry, discountPercent);
      const cost = unitCopper * quantity;
      if (!Number.isSafeInteger(cost) || cost < 0) return badRequest(reply, "Invalid merchant price");
      totalCopper += cost;
      changes.set(catalogEntryId, quantity);
      const create = (count: number) => createTimestamped("itm", {
        campaignId, systemId: actor.systemId, actorId: actor.id, type: entry.type, name: entry.name,
        data: dndMerchantCatalogItemData(merchant, entry, count, unitCopper * count),
      }) satisfies Item;
      const fresh = create(quantity);
      // A bag needs its own contents and a kit needs its own use counter. Keep
      // the number of emitted records bounded even when a catalog is free.
      if (separate(fresh)) {
        if (planned.length + quantity > 100) return badRequest(reply, "Choose up to 100 separate stacks, containers or tracked items at a time.");
        for (let index = 0; index < quantity; index++) planned.push({ item: create(1), unitCopper });
        continue;
      }
      const original = owned.find((item) =>
        item.data.merchantId === merchant.id && item.data.merchantCatalogEntryId === entry.id &&
        item.data.compendiumId === fresh.data.compendiumId && item.type === fresh.type && !separate(item) &&
        !dnd5eInventoryMetadata(item).parentItemId);
      if (!original) {
        planned.push({ item: fresh, unitCopper });
        continue;
      }
      const item = dnd5eInventoryApplyPatch(original, {
        quantity: dnd5eInventoryMetadata(original).quantity + dnd5eInventoryMetadata(fresh).quantity,
      });
      const paid = dnd5eMerchantLinePrice(Number(original.data.purchasedForGp ?? 0), 1).totalCopper + cost;
      if (!Number.isSafeInteger(paid)) return badRequest(reply, "Invalid stack value");
      item.data.purchasedForGp = paid / 100;
      planned.push({ original, item, unitCopper });
    }
    if (planned.length > 100) return badRequest(reply, "Choose up to 100 separate stacks, containers or tracked items at a time.");
    const inventory = new Map(owned.map((item) => [item.id, item]));
    for (const { item } of planned) inventory.set(item.id, item);
    dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner([...inventory.values()], { kind: "actor", actorId: actor.id }));
  } catch (error) {
    return badRequest(reply, error instanceof Error ? error.message : "Invalid inventory after purchase");
  }
  const funds = dnd5eCurrencyToCopper(actor.data.currency);
  if (!Number.isSafeInteger(funds) || !Number.isSafeInteger(totalCopper + dnd5eCurrencyToCopper(data.currency)))
    return badRequest(reply, "Invalid currency total");
  if (funds < totalCopper) return conflict(reply, "Insufficient currency");
  const updated: Dnd5eMerchantData = {
    ...data,
    ...(data.shop?.allowSales && { shop: shopStockReceipt(data.shop, actor.id, changes) }),
    ...(data.currency && { currency: dnd5eCurrencyAdd(data.currency, totalCopper) }),
    catalog: data.catalog.map((entry) => entry.availableQuantity === undefined || !changes.has(entry.id) ? entry :
      { ...entry, availableQuantity: entry.availableQuantity - changes.get(entry.id)! }),
  };
  const before = { actorUpdatedAt: actor.updatedAt, merchantUpdatedAt: merchant.updatedAt };
  const changedAt = nextRevisionTimestamp(actor.updatedAt, merchant.updatedAt, ...planned.map(({ item }) => item.updatedAt));
  actor.data = { ...actor.data, currency: dnd5eCurrencyAdd(actor.data.currency, -totalCopper) };
  actor.updatedAt = changedAt;
  merchant.data = { ...merchant.data, [DND5E_MERCHANT_DATA_KEY]: updated };
  merchant.updatedAt = changedAt;
  for (const { original, item } of planned) {
    item.updatedAt = changedAt;
    if (original) Object.assign(original, item);
    else store.state.items.push(item);
  }
  appendServerAuditLog(store, userId, {
    campaignId, action: "dnd.merchantPurchase", targetType: "item", targetId: single ? planned[0]!.item.id : merchant.id, before,
    after: { actorId: actor.id, merchantId: merchant.id, totalGp: totalCopper / 100, discountPercent,
      ...(single ? lines[0] : { lines }), openingId: data.shop?.openingId },
  });
  store.save();
  broadcastActorUpdated(broadcast, actor);
  broadcast(createEvent({ campaignId, type: "item.updated", actorUserId: userId, targetId: merchant.id, payload: merchant }));
  for (const { original, item } of planned) {
    broadcast(createEvent({ campaignId, type: original ? "item.updated" : "item.created", actorUserId: userId, targetId: item.id, payload: item }));
  }
  const visible = actorPayloadForUser(store, userId, actor);
  const receipt = { actor: visible, merchant: itemPayloadForUser(store, userId, merchant) };
  const items = planned.map(({ item }) => itemPayloadForUser(store, userId, item));
  if (!single) return { ...receipt, items, totalCopper, discountPercent };
  return {
    ...receipt, item: items[0], ...(items.length > 1 && { items }),
    purchase: { quantity: lines[0]!.quantity, unitPriceGp: planned[0]!.unitCopper / 100,
      totalPriceGp: totalCopper / 100, currency: visible.data.currency },
    warnings: data.currency ? [] : ["Merchant cash is not tracked; actor payment was still deducted"],
  };
}

export function registerDndShopRoutes(app: FastifyInstance, deps: ContentRouteDependencies) {
  const { store, broadcast } = deps;
  app.post<Trade>("/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId/haggle", async (request, reply) => {
    const visit = verifyVisit(deps, request, reply, request.headers["idempotency-key"], request.body?.expectedActorUpdatedAt);
    if (!("merchant" in visit)) return visit;
    const { actor, merchant, data, userId } = visit;
    if (Object.keys(request.body).some((key) => !["actorId", "expectedActorUpdatedAt", "expectedMerchantUpdatedAt"].includes(key)))
      return badRequest(reply, "Only the server may set the roll, DC and price.");
    if (!canCampaign(store, userId, actor.campaignId, "dice.roll")) return forbidden(reply, "Missing permission: dice.roll");
    if (!data.shop) return conflict(reply, "This merchant has fixed prices.");
    const offer = shopOffer(store, userId, actor, merchant.id, data.shop);
    if (!offer.formula) return conflict(reply, offer.unavailable ?? "You have already haggled this visit.");
    const { rolled, fairness } = rollFormulaWithFairness(offer.formula);
    const roll = createTimestamped("roll", {
      campaignId: actor.campaignId, userId, actorId: actor.id, label: "Haggle · " + merchant.name,
      settledHaggle: true, formula: offer.formula, terms: rolled.terms, total: rolled.total, fairness, visibility: "whisper" as const,
    }) satisfies DiceRoll;
    const updated = recordBargain(data, actor, userId, roll);
    const result = shopOffer(store, userId, actor, merchant.id, updated.shop);
    merchant.data = { ...merchant.data, [DND5E_MERCHANT_DATA_KEY]: updated };
    merchant.updatedAt = nextRevisionTimestamp(merchant.updatedAt);
    store.state.rolls.push(roll);
    saveCampaignRecord(deps, userId, merchant, {
      event: "item.updated", action: "dnd.merchantHaggle", targetType: "item",
      after: { actorId: actor.id, openingId: data.shop.openingId, rollId: roll.id, discountPercent: result.discountPercent },
    });
    broadcast(createEvent({ campaignId: actor.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
    return { roll, offer: result, merchant: itemPayloadForUser(store, userId, merchant) };
  });

  app.post<Trade>("/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId/checkout", async (request, reply) => {
    const visit = verifyVisit(deps, request, reply, request.headers["idempotency-key"], request.body?.expectedActorUpdatedAt);
    if (!("merchant" in visit)) return visit;
    const lines = basket(request.body.lines);
    if (!lines || Object.keys(request.body).some((key) => !["actorId", "lines", "expectedActorUpdatedAt", "expectedMerchantUpdatedAt"].includes(key)))
      return badRequest(reply, "Choose 1 to 50 distinct goods and 1 to 99 of each. The shop sets the prices.");
    return checkout(deps, reply, visit, lines, false);
  });

  app.post<Trade>("/api/v1/campaigns/:campaignId/dnd/merchants/:merchantId/buy", async (request, reply) => {
    const visit = verifyVisit(deps, request, reply, request.headers["idempotency-key"], request.body?.expectedActorUpdatedAt);
    if (!("merchant" in visit)) return visit;
    const lines = basket([{ catalogEntryId: request.body.catalogEntryId, quantity: request.body.quantity ?? 1 }]);
    if (!lines) return badRequest(reply, "Choose an item and a quantity from 1 to 99");
    return checkout(deps, reply, visit, lines, true);
  });
}
