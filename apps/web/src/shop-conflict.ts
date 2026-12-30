import type { Dnd5eInventoryOverview, Dnd5eShoppingLine, Item } from "@open-tabletop/core";
import { ApiError, apiPost } from "./api.js";
import { isStaleWriteError } from "./shared-mutation.js";
import { dndMerchantData } from "./shop-launcher.js";

export class UnconfirmedTrade extends Error {}

/** Look for the original receipt after a timeout or transport failure.
 * A lookup can never send a second order, even if the first never arrived. */
export async function postShopTrade<T>(path: string, body: unknown, options: { idempotencyKey: string; signal: AbortSignal }) {
  try {
    return await apiPost<T>(path, body, options);
  } catch (error) {
    if (options.signal.aborted || (error instanceof ApiError && error.status < 500 && error.status !== 408)) throw error;
    try {
      let confirmed = false;
      const receipt = await apiPost<T>(path, body, { ...options, replayOnly: true, onReplay: () => { confirmed = true; } });
      if (confirmed) return receipt;
    } catch {
      options.signal.throwIfAborted();
    }
    throw new UnconfirmedTrade();
  }
}

/** A rival customer's roll or purchase can move the merchant revision.
 * A new opening, changed hero or different offer needs a fresh decision. */
function sameOrder(before: Dnd5eInventoryOverview, after: Dnd5eInventoryOverview, merchant: Item, lines?: Dnd5eShoppingLine[]) {
  const next = after.merchants.find((item) => item.id === merchant.id);
  if (!before.actor || !after.actor || before.actor.id !== after.actor.id || before.actor.updatedAt !== after.actor.updatedAt ||
      before.campaignId !== after.campaignId || next?.campaignId !== merchant.campaignId) return;
  const original = dndMerchantData(merchant);
  const current = dndMerchantData(next);
  if (!original?.shop?.open || !original.shop.openingId || !current?.shop?.open ||
      current.shop.openingId !== original.shop.openingId || original.shop.discountPercent !== current.shop.discountPercent ||
      original.shop.maxDiscountPercent !== current.shop.maxDiscountPercent ||
      original.shop.bonusPerPoint !== current.shop.bonusPerPoint || original.shop.allowSales !== current.shop.allowSales) return;
  const offer = before.shopOffers?.find((row) => row.merchantId === merchant.id);
  const fresh = after.shopOffers?.find((row) => row.merchantId === merchant.id);
  if (!offer || !fresh || offer.discountPercent !== fresh.discountPercent || offer.result?.rollId !== fresh.result?.rollId ||
      offer.formula !== fresh.formula || offer.unavailable !== fresh.unavailable || (!lines && !fresh.formula)) return;
  // Catalog edits require closing the shop. A competing order may reduce
  // available stock within the same opening but cannot change the goods.
  for (const { catalogEntryId, quantity } of lines ?? []) {
    const a = original.catalog.find((row) => row.id === catalogEntryId);
    const b = current.catalog.find((row) => row.id === catalogEntryId);
    if (!a || !b || a.unitPriceGp !== b.unitPriceGp || (b.availableQuantity ?? Infinity) < quantity) return;
  }
  return next.updatedAt;
}

/** Retry only a confirmed rejection, never a lost response. Three other
 * shoppers may each get to the till first in a simultaneous party of four. */
export async function submitShopOrder<T>(
  before: Dnd5eInventoryOverview, merchant: Item, lines: Dnd5eShoppingLine[] | undefined,
  send: (revision: string) => Promise<T>, refresh: () => Promise<Dnd5eInventoryOverview>, signal: AbortSignal,
) {
  let revision = merchant.updatedAt;
  for (let retries = 0; ; retries++) {
    signal.throwIfAborted();
    try {
      return await send(revision);
    } catch (error) {
      if (signal.aborted || retries >= 3 || !isStaleWriteError(error) || !dndMerchantData(merchant)?.shop?.openingId) throw error;
      const body = error.body as { resourceType?: string; resourceId?: string };
      if (body.resourceType !== "item" || body.resourceId !== merchant.id) throw error;
      const latest = sameOrder(before, await refresh(), merchant, lines);
      if (!latest || latest === revision) throw error;
      revision = latest;
    }
  }
}
