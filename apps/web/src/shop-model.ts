import type {
  CompendiumCatalogEntry, Dnd5eInventoryOverview, Dnd5eMerchantCatalogEntry, Dnd5eMerchantData, Dnd5eShopOffer, Dnd5eShoppingLine,
} from "@open-tabletop/core";
import {
  dnd5eAmmunitionBundle, dnd5eAmmunitionCapacity, dnd5eGearUses, dnd5eInventoryMetadata, dnd5eShopBuyback, dnd5eShopPrice,
} from "@open-tabletop/api-contracts/dnd-gear";
import { t } from "./i18n.js";

export function coins(copper: number) {
  if (!copper) return "0 gp";
  return [Math.floor(copper / 100) && Math.floor(copper / 100) + " gp",
    Math.floor(copper / 10) % 10 && Math.floor(copper / 10) % 10 + " sp",
    copper % 10 && copper % 10 + " cp"].filter(Boolean).join(" ");
}

export const stockPack = (row: Dnd5eMerchantCatalogEntry) => row.data.sellByBundle === true ? dnd5eAmmunitionBundle(row.data) : 1;
export const stockName = (row: Dnd5eMerchantCatalogEntry) => row.name + (stockPack(row) > 1 ? " × " + stockPack(row) : "");
export const stockLimit = (row: Dnd5eMerchantCatalogEntry) => Math.min(99, row.availableQuantity ?? 99);
export const availability = (row: Dnd5eMerchantCatalogEntry) => row.availableQuantity === undefined ? t("In stock") :
  row.availableQuantity === 1 ? t("1 in stock") : row.availableQuantity ? t("{0} in stock", row.availableQuantity) : t("Sold out");

export function quoteBasket(catalog: Dnd5eMerchantCatalogEntry[], lines: Dnd5eShoppingLine[], discount: number) {
  let list = 0, price = 0, count = 0;
  let changed = false;
  const rows = lines.flatMap(({ catalogEntryId, quantity }) => {
    const entry = catalog.find((row) => row.id === catalogEntryId);
    if (!entry) { changed = true; return []; }
    if (quantity > stockLimit(entry)) changed = true;
    const cost = dnd5eShopPrice(entry, discount) * quantity;
    list += dnd5eShopPrice(entry, 0) * quantity;
    count += quantity;
    price += cost;
    return [{ entry, quantity, cost }];
  });
  return { rows, price, count, savings: list - price, changed };
}

export function returnableGoods(merchantId: string, data: Dnd5eMerchantData, overview: Dnd5eInventoryOverview, offer?: Dnd5eShopOffer) {
  if (!data.shop?.allowSales || !offer?.purchases?.length) return [];
  return overview.actorItems.flatMap((item) => {
    if (item.data.merchantId !== merchantId || item.actorId !== overview.actor?.id) return [];
    const entry = data.catalog.find((row) => row.id === item.data.merchantCatalogEntryId);
    const allowance = offer.purchases?.find((row) => row.catalogEntryId === entry?.id)?.quantity;
    const meta = dnd5eInventoryMetadata(item);
    const counter = dnd5eGearUses(item);
    if (!entry || !allowance || meta.container || dnd5eAmmunitionCapacity(item) || (counter && counter.current < counter.max) ||
        overview.attunement?.activeAttunedItemIds.includes(item.id) || overview.attunement?.inactiveAttunedItemIds.includes(item.id) ||
        overview.actorItems.some((row) => dnd5eInventoryMetadata(row).parentItemId === item.id)) return [];
    const bundle = stockPack(entry);
    const maximum = Math.min(allowance, Math.floor(meta.quantity / bundle));
    if (!maximum || !dnd5eShopBuyback(data, entry, maximum).totalCopper) return [];
    return [{ entry, item, bundle, maximum }];
  });
}

export const starterStock = {
  supplies: ["rations", "rope", "torch", "tinderbox", "waterskin", "oil", "bedroll", "crowbar", "grappling-hook", "backpack"],
  arms: ["dagger", "shortsword", "shortbow", "arrows", "crossbow-bolts", "leather-armor", "net"],
  remedies: ["healers-kit", "antitoxin", "potion-of-healing"],
} as const;

export function addGoods(catalog: Dnd5eMerchantCatalogEntry[], goods: CompendiumCatalogEntry[]) {
  const next = [...catalog];
  for (const { id, type, name, data } of goods) {
    if (type !== "item" || typeof data.costGp !== "number" || !Number.isFinite(data.costGp) || data.costGp < 0 ||
        next.length >= 200 || next.some((entry) => entry.compendiumEntryId === id || entry.id === id)) continue;
    const availableQuantity = data.costGp >= 20 ? 2 : data.costGp >= 1 ? 4 : 12;
    next.push({ id, compendiumEntryId: id, name, type, unitPriceGp: data.costGp, availableQuantity,
      data: dnd5eAmmunitionBundle(data) > 1 ? { ...data, sellByBundle: true } : data });
  }
  return next;
}

/** The server resolves the campaign's compendium entry. Send only the pack pricing flag for standard goods. */
export function stockPayload(catalog: Dnd5eMerchantCatalogEntry[]) {
  return catalog.map(({ data, ...row }) => ({
    ...row, data: row.compendiumEntryId ? (data.sellByBundle === true ? { sellByBundle: true } : {}) : data,
  }));
}
