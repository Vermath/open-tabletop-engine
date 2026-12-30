import { renderToStaticMarkup } from "react-dom/server";
import type { Actor, CompendiumCatalogEntry, Dnd5eInventoryOverview, Dnd5eMerchantData, Item } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api.js";
import { submitShopOrder } from "./shop-conflict.js";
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

describe("other players at the counter", () => {
  const before = { ...overview, shopOffers: [offer] };
  const lines = [{ catalogEntryId: "Line", quantity: 2 }];
  const conflict = new ApiError("stale", 409, { code: "stale_write", resourceType: "item", resourceId: merchant.id }, "");
  const latest = (stamp: string) => ({ ...before, merchants: [{ ...structuredClone(merchant), updatedAt: stamp }] });
  const signal = new AbortController().signal;

  it("lets all three other players go first and still settles a single click at the reviewed price", async () => {
    for (const order of [lines, undefined]) {
      let revision = 0;
      const send = vi.fn(async (key: string) => {
        if (key === "third") return "paid";
        throw conflict;
      });
      const refresh = async () => latest(["first", "second", "third"][revision++]!);
      expect(await submitShopOrder(before, merchant, order, send, refresh, signal)).toBe("paid");
      expect(send.mock.calls.flat()).toEqual([time, "first", "second", "third"]);
    }
  });

  it("never carries an order across changed stock, prices, owner rolls, sheets or openings", async () => {
    const next = latest("next");
    const replace = (data: Dnd5eMerchantData) => ({ ...next, merchants: [{ ...next.merchants[0]!, data: { dnd5eMerchant: data } }] });
    for (const change of [
      replace({ ...data, catalog: catalog.map((e) => ({ ...e, availableQuantity: 1 })) }),
      replace({ ...data, catalog: catalog.map((e) => ({ ...e, unitPriceGp: 9 })) }),
      replace({ ...data, shop: { ...data.shop!, openingId: "another" } }),
      replace({ ...data, shop: { ...data.shop!, maxDiscountPercent: 25 } }),
      { ...next, shopOffers: [{ ...offer, discountPercent: 15 }] },
      { ...next, actor: { ...hero, updatedAt: "a new sheet" } },
      { ...next, merchants: [] },
    ]) {
      const send = vi.fn().mockRejectedValue(conflict);
      await expect(submitShopOrder(before, merchant, lines, send, async () => change, signal)).rejects.toBe(conflict);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("stops on a lost response, a dismissed window or a busy counter", async () => {
    const lost = new Error("Network failed");
    let revision = 0;
    const refresh = vi.fn(async () => latest(String(++revision)));
    const send = vi.fn().mockRejectedValueOnce(lost).mockRejectedValue(conflict);
    await expect(submitShopOrder(before, merchant, lines, send, refresh, signal)).rejects.toBe(lost);
    expect(refresh).not.toHaveBeenCalled();
    await expect(submitShopOrder(before, merchant, lines, send, refresh, signal)).rejects.toBe(conflict);
    expect(refresh).toHaveBeenCalledTimes(3);
    const cancel = new AbortController();
    send.mockClear();
    await expect(submitShopOrder(before, merchant, undefined, send, async () => {
      cancel.abort();
      return latest("new");
    }, cancel.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("shop window", () => {
  it("shows a live entrance only for open shops while managers can prepare the first one", () => {
    const props = { actors: [hero], campaignId: base.campaignId };
    const closed = { ...merchant, data: { dnd5eMerchant: { ...data, shop: { ...data.shop, open: false } } } };
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage={false} merchants={[closed]} />)).toBe("");
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage={false} merchants={[merchant]} />)).toContain("Shop at The Lantern");
    expect(renderToStaticMarkup(<ShopLauncher {...props} canManage merchants={[]} />)).toContain("Manage shops");
    const editor = renderToStaticMarkup(<ShopManager {...props} locked={false} save={vi.fn()} />);
    expect(editor).toContain("Shopkeeper DC");
    expect(editor).toContain("Reward higher rolls");
    expect(editor).toContain("Total 15");
    expect(editor).toContain("Total 25+");
    expect(editor).toContain("30% off");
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

  it("shows a range to the shopper, a live preview to the GM and the same earned amount on both screens", () => {
    const active = { ...data.shop!, discountPercent: 10, maxDiscountPercent: 30 };
    const props = { ...handlers, overview, merchant, data: { ...data, shop: active }, hero, managing: false, locked: false, rolling: false };
    const initial = renderToStaticMarkup(<ShopCounter {...props} offer={offer} />);
    expect(initial).toContain("Roll Persuasion for 10–30% off");
    expect(initial).not.toContain("DC 15");
    const result = { rollId: "haggle", formula: "1d20+4", total: 18, success: true };
    const outcome = { ...offer, formula: undefined, result, discountPercent: 16 };
    const after = renderToStaticMarkup(<ShopCounter {...props} offer={outcome} />);
    expect(after).toContain("16% off until closing");
    expect(after).toContain("8 sp 4 cp");
    const shop = { ...active, bonusPerPoint: 2, dc: 15, attempts: [{ ...result, actorId: hero.id, userId: "customer" }] };
    const gm = { actors: [hero], campaignId: base.campaignId, merchant, locked: false, save: vi.fn() };
    const ledger = renderToStaticMarkup(<ShopManager {...gm} data={{ ...data, shop }} />);
    expect(ledger).toContain("DC 15 · 10–30% off");
    expect(ledger).toContain("18 · 16% off");
    const flat = renderToStaticMarkup(<ShopManager {...gm} data={{ ...data, shop: { ...data.shop!, open: false, dc: 12 } }} />);
    expect(flat).not.toContain("Bonus per point");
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
