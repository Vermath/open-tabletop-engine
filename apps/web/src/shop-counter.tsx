import type { Actor, Dnd5eInventoryOverview, Dnd5eMerchantCatalogEntry as Stock, Dnd5eMerchantData, Dnd5eShopOffer, Dnd5eShoppingLine, Item } from "@open-tabletop/core";
import { dnd5eCurrencyToCopper, dnd5eShopBuyback, dnd5eShopPrice } from "@open-tabletop/api-contracts/dnd-gear";
import { Backpack, Coins, Dices, FlaskConical, HandCoins, Minus, Plus, Search, Shield, ShoppingBasket, Swords, Utensils } from "lucide-react";
import { useRef, useState } from "react";
import { t } from "./i18n.js";
import { availability, coins, quoteBasket, returnableGoods, stockLimit, stockName } from "./shop-model.js";

interface CounterProps {
  merchant: Item;
  data: Dnd5eMerchantData;
  locked: boolean;
  rolling: boolean;
  managing: boolean;
  hero: Actor;
  overview: Dnd5eInventoryOverview;
  offer?: Dnd5eShopOffer;
  haggle(): void;
  buy(lines: Dnd5eShoppingLine[], reset: () => void): void;
  sell(item: Item, quantity: number): void;
}

function ItemIcon({ entry }: { entry: Stock }) {
  const words = [entry.data.category, entry.compendiumEntryId, entry.name].join(" ");
  const Icon = /armor|shield/i.test(words) ? Shield : /weapon|arrow|bolt|dagger|bow/i.test(words) ? Swords :
    /potion|antitoxin|vial|oil|flask|healer/i.test(words) ? FlaskConical : /ration|meal|food|water/i.test(words) ? Utensils : Backpack;
  return <span className="shop-icon"><Icon size={18} aria-hidden="true" /></span>;
}

function Stepper({ entry, value, maximum, change, minimum = 0, locked }: {
  entry: Stock; value: number; maximum: number; change(value: number): void; minimum?: number; locked: boolean;
}) {
  const [empty, setEmpty] = useState(false);
  return <div className="shop-step" role="group" aria-label={t("{0} quantity", entry.name)}>
    <button className="icon-button" type="button" disabled={locked || value <= minimum} aria-label={t("Remove one {0}", entry.name)}
      onClick={() => change(value - 1)}><Minus size={15} /></button>
    <input type="number" inputMode="numeric" aria-label={t("Quantity of {0}", entry.name)} min={minimum} max={maximum}
      value={empty ? "" : value} disabled={locked} onFocus={(event) => event.currentTarget.select()} onBlur={() => setEmpty(false)}
      onChange={({ currentTarget }) => {
        // Leave the row in place while a player clears the field to retype a quantity.
        setEmpty(!currentTarget.value);
        if (currentTarget.value) change(Math.min(maximum, Math.max(minimum, Math.trunc(currentTarget.valueAsNumber))));
      }} />
    <button className="icon-button" type="button" disabled={locked || value >= maximum} aria-label={t("Add one {0}", entry.name)}
      onClick={() => change(value + 1)}><Plus size={15} /></button>
  </div>;
}

function Bargain({ offer, data, locked, rolling, haggle, managing, hero }: CounterProps) {
  const { result, formula } = offer ?? {};
  if (!data.shop?.discountPercent) return <p className="shop-fixed">{t("Fixed prices")}</p>;
  return <div className="shop-bargain" role="status" aria-live="polite">
    {result ? <>
      <div className="shop-roll"><Dices size={19} /><strong>{result.total}</strong></div>
      <div><strong className={result.success ? "shop-open" : undefined}>
        {result.success ? t("{0}% off until closing", offer!.discountPercent) : t("The shopkeeper holds firm.")}
      </strong><small>{t("Persuasion {0} · {1} rolled {2}", result.formula, hero.name, result.total)}</small></div>
    </> : formula ? <>
      <div><strong>{data.shop.maxDiscountPercent
        ? t("Roll Persuasion for {0}–{1}% off", data.shop.discountPercent, data.shop.maxDiscountPercent)
        : t("Roll Persuasion for {0}% off", data.shop.discountPercent)}</strong>
        {data.shop.maxDiscountPercent && <small>{t("Higher totals earn a bigger discount.")}</small>}
        <small>{t("One try per player and hero until closing. A miss keeps list prices.")}</small>
        {managing && <small className="status-warn">{t("This spends {0}’s attempt.", hero.name)}</small>}
      </div>
      <button type="button" className="ghost-button" disabled={locked} onClick={haggle}>
        <Dices size={18} className={rolling ? "spin" : undefined} />{t("Haggle")} · {formula}
      </button>
    </> : <small>{t(offer?.unavailable ?? t("Haggling unavailable"))}</small>}
  </div>;
}

function Buyback({ row, data, locked, sell }: {
  row: ReturnType<typeof returnableGoods>[number]; data: Dnd5eMerchantData; locked: boolean; sell: CounterProps["sell"];
}) {
  const { entry, item, maximum, bundle } = row;
  const [count, setCount] = useState(1);
  const quantity = Math.min(count, maximum);
  const { totalCopper } = dnd5eShopBuyback(data, entry, quantity);
  return <div className="shop-return">
    <div className="shop-stat"><span>{stockName(entry)}</span>
      <Stepper entry={entry} value={quantity} maximum={maximum} minimum={1} locked={locked} change={setCount} />
    </div>
    <button className="ghost-button" type="button" disabled={locked || !totalCopper}
      onClick={() => sell(item, quantity * bundle)}><HandCoins size={16} />{t("Return for {0}", coins(totalCopper))}</button>
  </div>;
}

export function ShopCounter(props: CounterProps) {
  const { hero, merchant, data, overview, offer, locked, sell, buy } = props;
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Dnd5eShoppingLine[]>([]);
  const preview = useRef<HTMLElement>(null);
  const discount = offer?.discountPercent ?? 0;
  const wallet = dnd5eCurrencyToCopper(hero.data.currency);
  const { rows, price, savings, count, changed } = quoteBasket(data.catalog, lines, discount);
  const matching = data.catalog.filter((row) => row.name.toLowerCase().includes(query.trim().toLowerCase()));
  const returns = returnableGoods(merchant.id, data, overview, offer);
  const missing = price - wallet;
  function adjust(entry: Stock, quantity: number) {
    setLines((old) => quantity === 0 ? old.filter((line) => line.catalogEntryId !== entry.id) :
      old.some((row) => row.catalogEntryId === entry.id) ?
        old.map((row) => row.catalogEntryId === entry.id ? { ...row, quantity } : row) :
        [...old, { catalogEntryId: entry.id, quantity }]);
  }
  return <div className="shop-form">
    <div className="shop-body shop-buy">
      <section className="shop-shelf">
        {data.description && <p className="shop-greeting">{data.description}</p>}
        <Bargain {...props} />
        <label className="shop-search"><Search size={16} aria-hidden="true" />
          <input type="search" value={query} aria-label={t("Search stock")} placeholder={t("Search stock")} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {matching.length === 0 && <p>{query ? t("No matches.") : t("No goods for sale.")}</p>}
        {matching.map((entry) => {
          const quantity = lines.find((line) => line.catalogEntryId === entry.id)?.quantity ?? 0;
          const list = dnd5eShopPrice(entry, 0), unit = dnd5eShopPrice(entry, discount);
          const max = stockLimit(entry);
          return <div className="shop-good" key={entry.id}>
            <ItemIcon entry={entry} />
            <div><strong>{stockName(entry)}</strong><small>{availability(entry)}
              {typeof entry.data.weightLb === "number" && entry.data.weightLb > 0 && " · " + entry.data.weightLb + " lb"}</small>
            </div>
            <div className="shop-price">{unit < list && <del>{coins(list)}</del>}<strong>{coins(unit)}</strong></div>
            {quantity ? <Stepper entry={entry} value={quantity} maximum={max} change={(n) => adjust(entry, n)} locked={locked} /> :
              <button type="button" className="ghost-button" disabled={locked || !max || lines.length >= 50}
                aria-label={t("Add {0} to basket", stockName(entry))} onClick={() => adjust(entry, 1)}><Plus size={15} />{t("Add")}</button>}
          </div>;
        })}
      </section>
      <aside className="shop-info" ref={preview} tabIndex={-1} aria-label={t("Basket")}>
        <h3><ShoppingBasket size={19} />{t("Basket")} <small>({count})</small></h3>
        <div className="shop-stat shop-wallet"><span>{hero.name}</span><strong><Coins size={16} /> {coins(wallet)}</strong></div>
        {!lines.length && <p>{t("Add goods and pay once. Your pack and purse update together.")}</p>}
        {rows.map(({ entry, quantity, cost }) => <div className="shop-stat" key={entry.id}>
          <span>{quantity} × {stockName(entry)}{quantity > stockLimit(entry) && <small className="status-bad">{availability(entry)}</small>}</span>
          <strong>{coins(cost)}</strong>
          <button className="icon-button" aria-label={t("Remove {0}", entry.name)} disabled={locked} onClick={() => adjust(entry, 0)}><Minus size={15} /></button>
        </div>)}
        {!!savings && <div className="shop-stat shop-open"><span>{t("You save")}</span><strong>{coins(savings)}</strong></div>}
        {lines.length > 0 && <>
          {missing > 0 ? <p className="status-warn">{t("Short by {0}.", coins(missing))}</p> :
            <div className="shop-stat"><span>{t("After purchase")}</span><strong>{coins(-missing)}</strong></div>}
          {changed && <p className="status-warn" role="alert">{t("Stock changed. Adjust your basket.")}</p>}
          <button className="ghost-button" disabled={locked} onClick={() => setLines([])}>{t("Clear basket")}</button>
        </>}
        {data.shop?.allowSales && <section className="shop-returns"><h4>{t("Buyback")}</h4>
          {returns.length ? returns.map((row) => <Buyback key={row.item.id} row={row} data={data} locked={locked} sell={sell} />) :
            <p>{t("Eligible purchases can be returned here until closing.")}</p>}
        </section>}
      </aside>
    </div>
    <footer className="shop-footer">
      <button type="button" className="shop-balance" onClick={() => { preview.current?.scrollIntoView({ block: "start" }); preview.current?.focus({ preventScroll: true }); }}>
        <span>{lines.length || returns.length ? t("View basket ({0})", count) : t("{0}’s purse", hero.name)}</span><strong>{coins(wallet)}</strong>
      </button>
      <button type="button" className="primary-button" disabled={locked || changed || !lines.length || missing > 0}
        onClick={() => buy(lines, () => { setLines([]); setQuery(""); })}>
        <ShoppingBasket size={17} />{lines.length ? t("Buy for {0}", coins(price)) : t("Empty basket")}
      </button>
    </footer>
  </div>;
}
