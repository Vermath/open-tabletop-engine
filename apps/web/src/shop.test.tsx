import { renderToStaticMarkup } from "react-dom/server";
import type { Actor, CompendiumCatalogEntry, Dnd5eInventoryOverview, Dnd5eMerchantData, Item } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { ShopCounter } from "./shop-counter.js";
import { ShopLauncher } from "./shop-launcher.js";
import { ShopManager } from "./shop-manager.js";
import { addGoods, coins, quoteBasket, returnableGoods, stockName, stockPayload } from "./shop-model.js";

const time = "2026-07-17T12:00:00.000Z";
const base = { campaignId: "camp_shop", systemId: "dnd-5e-srd", createdAt: time, updatedAt: time };
const hero: Actor = { ...base, id: "ash", name: "Ash", type: "character", ownerUserId: "customer",
  permissions: {}, data: { currency: { gp: 13 } } };
const goods = (id: string, data: Record<string, unknown>) => ({ id, type: "item", name: id, data }) as CompendiumCatalogEntry;
const catalog = addGoods([], [
  goods("Arrows", { costGp: 1, amountPerPurchase: 20, weightLb: 1, ammunition: "arrows" }),
  goods("Line", { costGp: 1.05 }),
  goods("Torch", { costGp: 0.01 }),
  goods("Unpriced", {}),
]);
const data: Dnd5eMerchantData = {
  version: 1, name: "The Lantern", description: "Light your way.", catalog, buybackRate: 0.5,
  shop: { open: true, discountPercent: 15, allowSales: true, openingId: "opening" },
};
const merchant: Item = { ...base, id: "stall", name: data.name, type: "dnd5e-merchant", data: { dnd5eMerchant: data } };
const overview: Dnd5eInventoryOverview = {
  campaignId: base.campaignId, campaignUpdatedAt: time, actor: hero, actorItems: [],
  merchants: [merchant], partyStashItems: [], lootItems: [], warnings: [],
};
const offer = { merchantId: merchant.id, formula: "1d20+4", discountPercent: 0 };
const handlers = { haggle: vi.fn(), buy: vi.fn(), sell: vi.fn() };

describe("shop window", () => {
  it("shows a live entrance only for open shops while managers can prepare the first one", () => {
    const props = { actors: [hero], campaignId: base.campaignId };
    const closed = { ...merchant, data: { dnd5eMerchant: { ...data, shop: { ...data.shop, open: false } } } };
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage={false} merchants={[closed]} />)).toBe("");
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage={false} merchants={[merchant]} />)).toContain("Shop at The Lantern");
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage merchants={[]} />)).toContain("Manage shops");
    const editor = renderToStaticMarkup(<ShopManager {...props} locked={false} save={vi.fn()} />);
    expect(editor).toContain("Shopkeeper DC");
    expect(editor).toContain("Save closed");
    expect(editor).toContain("Open shop");
  });

  it("keeps the DC private, reports a single result and never invites a second roll", () => {
    const props = { ...handlers, overview, merchant, data, hero, managing: false, locked: false, rolling: false };
    const initial = renderToStaticMarkup(<ShopCounter {...props} offer={offer} />);
    expect(initial).toContain("Haggle");
    expect(initial).toContain("1d20+4");
    expect(initial).not.toContain("Shopkeeper DC");
    const outcome = { ...offer, formula: undefined, result: { rollId: "r", formula: "1d20+4", total: 19, success: true }, discountPercent: 15 };
    const after = renderToStaticMarkup(<ShopCounter {...props} offer={outcome} />);
    expect(after).toContain("15% off until closing");
    expect(after).toContain("Ash rolled 19");
    expect(after).not.toContain("Haggle");
    expect(after).toContain("8 sp 5 cp");
    expect(after).toContain("13 gp");
  });

  it("keeps pack sizes on edited prices, skips unpriced goods and catches stale stock before payment", () => {
    expect(catalog).toHaveLength(3);
    expect(stockName(catalog[0]!)).toBe("Arrows × 20");
    expect(stockPayload(catalog)[0]!.data).toEqual({ sellByBundle: true });
    expect(addGoods(catalog, [goods("Torch", { costGp: 0 })])).toEqual(catalog);
    const basket = [{ catalogEntryId: "Arrows", quantity: 2 }, { catalogEntryId: "Line", quantity: 2 }, { catalogEntryId: "Torch", quantity: 1 }];
    const result = quoteBasket(catalog, basket, 15);
    expect(result).toMatchObject({ count: 5, savings: 62, price: 349, changed: false });
    expect(coins(result.price)).toBe("3 gp 4 sp 9 cp");
    expect(quoteBasket(catalog.slice(1), basket, 15).changed).toBe(true);
    expect(quoteBasket(catalog.map((e) => ({ ...e, availableQuantity: 1 })), basket, 15).changed).toBe(true);
  });

  it("offers only whole paid packs from this opening, capped to the receipt balance", () => {
    const arrows = { ...merchant, id: "pack", actorId: hero.id, type: "item",
      data: { merchantId: merchant.id, merchantCatalogEntryId: "Arrows", quantity: 39 } };
    const owned = { ...overview, actorItems: [arrows] };
    const receipt = { ...offer, purchases: [{ catalogEntryId: "Arrows", quantity: 2 }] };
    expect(returnableGoods(merchant.id, data, owned, offer)).toEqual([]);
    expect(returnableGoods(merchant.id, data, owned, receipt)).toMatchObject([{ maximum: 1, bundle: 20 }]);
    arrows.data.quantity = 80;
    expect(returnableGoods(merchant.id, data, owned, receipt)).toMatchObject([{ maximum: 2 }]);
    expect(returnableGoods("elsewhere", data, owned, receipt)).toEqual([]);
  });
});
