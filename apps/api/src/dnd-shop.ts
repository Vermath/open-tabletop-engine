import { createId, type Actor, type Dnd5eMerchantData, type Dnd5eShopOffer, type Dnd5eShopState } from "@open-tabletop/core";
import { dnd5eHaggleDiscount, dnd5eMerchantData, dnd5eShopTerms } from "@open-tabletop/system-sdk";
import { systemQuickRollsForStore } from "./actor-runtime.js";
import { actorItems, canCampaign, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export function changeShop(value: unknown, current?: Dnd5eShopState): Dnd5eShopState | string | undefined {
  if (value === undefined) return current;
  const terms = dnd5eShopTerms(value);
  if (!terms || !isRecord(value) || Object.keys(value).some((key) => !["open", "dc", "discountPercent", "bonusPerPoint", "maxDiscountPercent", "allowSales"].includes(key))) {
    return "Choose a DC from 1 to 40 and a discount from 0 to 50%. For scaling, set a positive base, a bonus of 1 to 50 points and a higher maximum up to 50%.";
  }
  if (current?.open && terms.open) {
    if (current.dc !== terms.dc || current.discountPercent !== terms.discountPercent ||
        current.bonusPerPoint !== terms.bonusPerPoint || current.maxDiscountPercent !== terms.maxDiscountPercent ||
        current.allowSales !== terms.allowSales)
      return "Close the shop before changing the terms for a new opening.";
    return current;
  }
  return { ...terms, purchases: [], attempts: [], ...(terms.open && { openingId: createId("visit") }) };
}

export function shopCustomer(store: StateStore, userId: string, actor: Actor) {
  return actor.type === "character" && canUpdateActorForUser(store, userId, actor) &&
    canReadActorPrivateData(store, userId, actor.campaignId, actor) &&
    (actor.ownerUserId === userId || canCampaign(store, userId, actor.campaignId, "campaign.update"));
}

export function isShopTrade(method: string, route?: string) {
  return method === "POST" && /^\/api\/v1\/campaigns\/:campaignId\/dnd\/merchants\/:merchantId\/(haggle|checkout|buy|sell)$/.test(route ?? "");
}

/** A hero can change owners without a change to either player's campaign role. */
export function canReadTradeReceipt(store: StateStore, userId: string, params: unknown, body: unknown) {
  if (!isRecord(params) || !isRecord(body) || typeof params.campaignId !== "string") return false;
  const { campaignId, merchantId } = params;
  const actor = store.state.actors.find((a) => a.campaignId === campaignId && a.id === body.actorId);
  const item = store.state.items.find((i) => i.campaignId === campaignId && i.id === merchantId);
  const data = item && dnd5eMerchantData(item);
  if (!actor || !data || !canCampaign(store, userId, campaignId, "actor.read")) return false;
  return data.shop ? data.shop.open && shopCustomer(store, userId, actor) : canUpdateActorForUser(store, userId, actor);
}

function shopper(actor: Actor, userId: string) {
  // A GM helping a player spends the same attempt that player would use.
  return actor.ownerUserId ?? userId;
}

export function shopDiscount(shop: Dnd5eShopState | undefined, actor: Actor, userId: string) {
  if (!shop?.open) return 0;
  const attempt = shop.attempts?.find((row) => row.actorId === actor.id && row.userId === shopper(actor, userId));
  return attempt ? dnd5eHaggleDiscount(shop, attempt.total) : 0;
}

export function shopOffer(store: StateStore, userId: string, actor: Actor, merchantId: string, shop: Dnd5eShopState): Dnd5eShopOffer {
  if (!shopCustomer(store, userId, actor)) return { merchantId, discountPercent: 0, unavailable: "Choose a character you control" };
  const purchases = shop.purchases?.filter((row) => row.actorId === actor.id)
    .map(({ catalogEntryId, quantity }) => ({ catalogEntryId, quantity }));
  const base = { merchantId, discountPercent: 0, purchases };
  if (!shop.open || !shop.openingId || !shop.dc || !shop.attempts) return { ...base, unavailable: "Shop closed" };
  if (!shop.discountPercent) return { ...base, unavailable: "Fixed prices" };
  const customer = shopper(actor, userId);
  const attempt = shop.attempts.find((row) => row.actorId === actor.id || row.userId === customer);
  if (attempt) {
    if (attempt.actorId !== actor.id || attempt.userId !== customer)
      return { ...base, unavailable: "This player or character has already haggled here." };
    const { rollId, formula, total, success } = attempt;
    return { ...base, result: { rollId, formula, total, success }, discountPercent: dnd5eHaggleDiscount(shop, total) };
  }
  if (!canCampaign(store, userId, actor.campaignId, "dice.roll")) return { ...base, unavailable: "Dice permission required" };
  const check = systemQuickRollsForStore(store, actor, actorItems(store, actor)).find((roll) => roll.id === "skill-persuasion");
  return check ? { ...base, formula: check.formula } : { ...base, unavailable: "Persuasion is unavailable on this sheet." };
}

export function recordBargain(data: Dnd5eMerchantData, actor: Actor, userId: string, roll: { id: string; total: number; formula: string }) {
  const shop = data.shop!;
  const attempt = { actorId: actor.id, userId: shopper(actor, userId), rollId: roll.id,
    total: roll.total, formula: roll.formula, success: roll.total >= shop.dc! };
  return { ...data, shop: { ...shop, attempts: [...shop.attempts!, attempt] } };
}

/** The sheet can be restocked manually. Bound automated returns to real paid quantities at this counter. */
export function shopStockReceipt(shop: Dnd5eShopState, actorId: string, changes: Map<string, number>): Dnd5eShopState {
  const purchases = [...(shop.purchases ?? [])];
  for (const [catalogEntryId, amount] of changes) {
    const index = purchases.findIndex((row) => row.actorId === actorId && row.catalogEntryId === catalogEntryId);
    const quantity = (purchases[index]?.quantity ?? 0) + amount;
    if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("Invalid shop receipt");
    if (index >= 0) purchases.splice(index, 1);
    if (quantity) purchases.push({ actorId, catalogEntryId, quantity });
  }
  return { ...shop, purchases };
}
