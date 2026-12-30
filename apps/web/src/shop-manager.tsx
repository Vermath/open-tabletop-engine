import type { Actor, CompendiumCatalogEntry, Dnd5eMerchantCatalogEntry as Stock, Dnd5eMerchantData, Dnd5eShopTerms, Item } from "@open-tabletop/core";
import { dnd5eCurrencyToCopper, dnd5eHaggleDiscount, dnd5eShopPrice } from "@open-tabletop/api-contracts/dnd-gear";
import { DoorClosed, DoorOpen, LockKeyhole, PackagePlus, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { apiGet } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import { addGoods, availability, coins, starterStock, stockName, stockPayload } from "./shop-model.js";

interface ManagerProps {
  merchant?: Item;
  data?: Dnd5eMerchantData;
  campaignId: string;
  actors: Actor[];
  locked: boolean;
  save(payload: { shop: Dnd5eShopTerms } & Record<string, unknown>): void;
}

function DiscountPreview({ terms }: { terms: Dnd5eShopTerms }) {
  const { dc, discountPercent, bonusPerPoint, maxDiscountPercent } = terms;
  if (!bonusPerPoint || !maxDiscountPercent) return null;
  const span = Math.ceil((maxDiscountPercent - discountPercent) / bonusPerPoint);
  const totals = span > 1 ? [dc, dc + Math.floor(span / 2), dc + span] : [dc, dc + span];
  return <div className="shop-discounts" role="group" aria-label={t("Discount by roll total")} aria-live="polite">
    {totals.map((total) => <div key={total}>
      <small>{t("Total {0}", total === dc + span ? total + "+" : total)}</small>
      <strong>{t("{0}% off", dnd5eHaggleDiscount(terms, total))}</strong>
    </div>)}
  </div>;
}

export function ShopManager(props: ManagerProps) {
  const { merchant, data, actors, locked, save } = props;
  const shop = data?.shop;
  if (!data || !shop?.open) return <StockEditor key={merchant?.updatedAt} {...props} />;
  return <div className="shop-body shop-live">
    <section className="shop-info">
      <h3 className="shop-open" aria-live="polite"><DoorOpen size={18} />{t("Open for the party")}</h3>
      {data.description && <p>{data.description}</p>}
      <div className="shop-stat"><span>{t("Persuasion")}</span>
        <strong>{shop.maxDiscountPercent ? t("DC {0} · {1}–{2}% off", shop.dc, shop.discountPercent, shop.maxDiscountPercent) :
          shop.discountPercent ? t("DC {0} · {1}% off", shop.dc, shop.discountPercent) : t("Fixed prices")}</strong></div>
      <DiscountPreview terms={{ ...shop, dc: shop.dc! }} />
      <div className="shop-stat"><span>{t("Buyback")}</span><strong>{shop.allowSales ? Math.round(data.buybackRate * 100) + "%" : t("Off")}</strong></div>
      {data.currency && <div className="shop-stat"><span>{t("Till")}</span><strong>{coins(dnd5eCurrencyToCopper(data.currency))}</strong></div>}
      <h4>{t("Haggle results")}</h4>
      {shop.attempts?.length ? shop.attempts.map((attempt) => <div className="shop-stat" key={attempt.rollId}>
        <span>{actors.find((hero) => hero.id === attempt.actorId)?.name ?? t("Former hero")}</span>
        <strong className={attempt.success ? "shop-open" : undefined}>
          {attempt.total} · {attempt.success ? t("{0}% off", dnd5eHaggleDiscount(shop, attempt.total)) : t("List price")}
        </strong>
      </div>) : <p>{t("No one has haggled yet.")}</p>}
      <p>{t("Closing ends offers and returns. Reopening gives every player a fresh attempt.")}</p>
      <button type="button" className="primary-button" disabled={locked}
        onClick={() => save({ shop: { open: false, dc: shop.dc!, discountPercent: shop.discountPercent, allowSales: shop.allowSales,
          bonusPerPoint: shop.bonusPerPoint, maxDiscountPercent: shop.maxDiscountPercent } })}>
        <DoorClosed size={16} />{t("Close shop")}
      </button>
    </section>
    <section className="shop-shelf">
      <h3>{t("Stock")} <small>({data.catalog.length})</small></h3>
      {data.catalog.map((row) => <div className="shop-stat" key={row.id}>
        <span>{stockName(row)}<small>{coins(dnd5eShopPrice(row, 0))}</small></span><strong>{availability(row)}</strong>
      </div>)}
    </section>
  </div>;
}

function StockEditor({ merchant, campaignId, data, locked, save }: ManagerProps) {
  const [stock, setStock] = useState(data?.catalog ?? []);
  const [returns, setReturns] = useState(data?.shop?.allowSales ?? false);
  const [dc, setDc] = useState(String(data?.shop?.dc ?? 15));
  const [discount, setDiscount] = useState(String(data?.shop?.discountPercent ?? 10));
  const [scaling, setScaling] = useState(merchant ? !!data?.shop?.bonusPerPoint : true);
  const [bonus, setBonus] = useState(String(data?.shop?.bonusPerPoint ?? 2));
  const [maximum, setMaximum] = useState(String(data?.shop?.maxDiscountPercent ?? Math.max(30, (data?.shop?.discountPercent ?? 10) + 1)));
  const base = Number(discount);
  const canScale = base > 0 && base < 50;
  const scaled = scaling && canScale;
  const terms: Dnd5eShopTerms = {
    open: false, dc: Number(dc), discountPercent: base, allowSales: returns,
    ...(scaled && { bonusPerPoint: Number(bonus), maxDiscountPercent: Number(maximum) }),
  };
  const validPreview = [terms.dc, base, Number(bonus), Number(maximum)].every(Number.isInteger) &&
    terms.dc >= 1 && terms.dc <= 40 && Number(bonus) >= 1 && Number(bonus) <= 50 && Number(maximum) > base && Number(maximum) <= 50;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const open = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "open";
    const catalog = stock.map((row) => {
      const available = form.get("stock-" + row.id);
      return { ...row, unitPriceGp: Number(form.get("price-" + row.id)), availableQuantity: available ? Number(available) : undefined };
    });
    const gp = form.get("till");
    save({
      name: String(form.get("name")).trim(), description: String(form.get("description")).trim(),
      buybackRate: returns ? Number(form.get("rate")) / 100 : data?.buybackRate ?? 0.5,
      currency: gp ? { cp: Math.round(Number(gp) * 100) } : null,
      shop: { ...terms, open },
      catalog: stockPayload(catalog),
    });
  }
  return <form className="shop-form" onSubmit={submit}>
    <div className="shop-body">
      <section className="shop-info">
        <h3><LockKeyhole size={16} />{t("Shopkeeper")}</h3>
        {merchant && !data?.shop && <p className="status-warn">{t("This merchant is always available. Saving lets you open and close the shop and applies the buyback policy below.")}</p>}
        <label>{t("Shop name")}<input name="name" required pattern=".*\S.*" maxLength={120} placeholder={t("e.g. The Lantern & Line")} defaultValue={data?.name} /></label>
        <label>{t("Greeting")}<textarea name="description" maxLength={1000} rows={2} defaultValue={data?.description}
          placeholder={t("What does the shopkeeper say?")} /></label>
        <div className="shop-fields">
          <label>{t("Shopkeeper DC")}<input name="dc" type="number" min={1} max={40} required value={dc} onChange={(e) => setDc(e.target.value)} /></label>
          <label>{scaled ? t("Base discount (%)") : t("Discount (%)")}<input type="number" min={0} max={50} required value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
        </div>
        {canScale && <label className="shop-check"><input type="checkbox" checked={scaling} onChange={(e) => setScaling(e.target.checked)} />
          {t("Reward higher rolls")}</label>}
        {scaled && <>
          <div className="shop-fields">
            <label>{t("Bonus per point")}<input type="number" min={1} max={50} required value={bonus} onChange={(e) => setBonus(e.target.value)} /></label>
            <label>{t("Maximum (%)")}<input type="number" min={base + 1} max={50} required value={maximum} onChange={(e) => setMaximum(e.target.value)} /></label>
          </div>
          {validPreview ? <>
            <p>{t("Matching the DC earns the base discount. Each point above it takes another {0}% off the list price.", Number(bonus))}</p>
            <DiscountPreview terms={terms} />
          </> : <p className="status-warn" role="alert">{t("Use whole numbers. The maximum must exceed the base and cannot exceed 50%.")}</p>}
        </>}
        <p>{base ? t("One private Persuasion check per player and hero per opening. A miss keeps list prices. Set 0% to disable haggling.") :
          t("Fixed prices. Set a discount up to 50% to allow haggling.")}</p>
        <label className="shop-check"><input type="checkbox" checked={returns} onChange={(event) => setReturns(event.target.checked)} />
          {t("Buy back purchases")}</label>
        {returns && <>
          <label>{t("Buyback (% of list)")}<input name="rate" type="number" min={1} max={100} step="any" required
            defaultValue={(data?.buybackRate || 0.5) * 100} /></label>
          <p>{t("Only eligible goods bought by that hero this opening. Payouts are capped at the lowest shop price.")}</p>
        </>}
        <label>{t("Till (gp)")}<input name="till" type="number" min={0} step="0.01"
          defaultValue={data?.currency ? dnd5eCurrencyToCopper(data.currency) / 100 : ""} placeholder={t("Leave blank for untracked cash")} /></label>
      </section>
      <section className="shop-shelf">
        <h3><PackagePlus size={18} />{t("Stock")} <small>({stock.length}/200)</small></h3>
        <StockPicker campaignId={campaignId} stock={stock} change={setStock} />
        {stock.length > 0 && <>
          <div aria-hidden="true" className="shop-stock-row shop-labels">
            <span>{t("Item")}</span><span>{t("Price (gp)")}</span><span>{t("Qty")}</span>
          </div>
          {stock.map((row) => <div className="shop-stock-row" key={row.id}>
            <span>{stockName(row)}</span>
            <input type="number" name={"price-" + row.id} aria-label={t("{0} price in gp", row.name)} min={0} max={10000000}
              step="0.01" required defaultValue={row.unitPriceGp} />
            <input type="number" name={"stock-" + row.id} aria-label={t("{0} stock", row.name)} min={0} max={999999}
              placeholder="∞" defaultValue={row.availableQuantity} />
            <button type="button" className="icon-button" aria-label={t("Remove {0}", row.name)} onClick={() => setStock(stock.filter((item) => item !== row))}>
              <Trash2 size={15} /></button>
          </div>)}
          <p>{t("Leave stock blank for unlimited supply. Zero marks an item sold out.")}</p>
        </>}
      </section>
    </div>
    <footer className="shop-footer">
      <button type="submit" value="closed" className="ghost-button" disabled={locked}>{t("Save closed")}</button>
      <button type="submit" value="open" className="primary-button" disabled={locked || !stock.length}><DoorOpen size={17} />{t("Open shop")}</button>
    </footer>
  </form>;
}

function StockPicker({ campaignId, stock, change }: { campaignId: string; stock: Stock[]; change(rows: Stock[]): void }) {
  const [entries, setEntries] = useState<CompendiumCatalogEntry[]>();
  const [query, setQuery] = useState("");
  const [custom, setCustom] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void apiGet<{ entries: CompendiumCatalogEntry[] }>("/api/v1/campaigns/" + encodeURIComponent(campaignId) +
      "/systems/dnd-5e-srd/compendium?type=item", { signal: abort.signal }).then((result) => {
      if (!abort.signal.aborted) setEntries(result.entries.filter((row) => row.type === "item" && Number.isFinite(row.data.costGp)));
    }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [campaignId]);
  const available = entries?.filter((row) => !stock.some((entry) => entry.id === row.id || entry.compendiumEntryId === row.id)) ?? [];
  const groups = [[t("Supplies"), starterStock.supplies], [t("Arms"), starterStock.arms], [t("Remedies"), starterStock.remedies]] as const;
  const matches = available.filter((row) => row.name.toLowerCase().includes(query.trim().toLowerCase()));
  if (stock.length >= 200) return <p>{t("Stock is full.")}</p>;
  return <>
    {failed ? <p role="alert">{t("Couldn’t load the compendium. You can still add custom goods.")}</p> : <>
      <div className="shop-presets">{groups.map(([label, ids]) => {
        const goods = available.filter((item) => ids.some((id) => item.id === id));
        return <button type="button" className="ghost-button" key={label} disabled={!goods.length}
          onClick={() => change(addGoods(stock, goods))}><Plus size={14} />{label}</button>;
      })}</div>
      <label className="shop-search"><Search size={16} aria-hidden="true" />
        <input type="search" value={query} aria-label={t("Search priced items")} disabled={!entries}
          placeholder={entries ? t("Search priced items") : t("Loading…")} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </label>
      {query.trim() && <div className="shop-matches">
        {matches.length ? matches.map((entry) => <button type="button" className="ghost-button" key={entry.id}
          onClick={() => { change(addGoods(stock, [entry])); setQuery(""); }}>
          <Plus size={14} />{entry.name}<small>{entry.data.costGp as number} gp</small>
        </button>) : <p>{t("No more matches.")}</p>}
      </div>}
    </>}
    <details className="shop-custom">
      <summary>{t("Custom good")}</summary>
      <div className="shop-fields">
        <input aria-label={t("Custom item name")} maxLength={160} value={custom} placeholder={t("Item name")}
          onChange={(event) => setCustom(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
        <button type="button" className="ghost-button" disabled={!custom.trim()} onClick={() => {
          change([{ name: custom.trim(), id: "stock-" + browserUuid(), unitPriceGp: 1, availableQuantity: 1, type: "item", data: {} }, ...stock]);
          setCustom("");
        }}><Plus size={14} />{t("Add")}</button>
      </div>
    </details>
  </>;
}
