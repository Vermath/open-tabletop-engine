import type { Dnd5eInventoryOverview, Dnd5eShopTerms, Dnd5eShoppingLine, Item } from "@open-tabletop/core";
import { Plus, RefreshCw, Store, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet, apiPatch, apiPost } from "./api.js";
import { errorMessage } from "./browser-output.js";
import { t } from "./i18n.js";
import { isStaleWriteError, opaqueMutationKey } from "./shared-mutation.js";
import { postShopTrade, submitShopOrder, UnconfirmedTrade } from "./shop-conflict.js";
import { dndMerchantData, type ShopContext } from "./shop-launcher.js";
import { ShopManager } from "./shop-manager.js";
import { ShopCounter } from "./shop-counter.js";
import { coins } from "./shop-model.js";
import "./shop.css";

type Receipt = { merchant: Item; totalCopper?: number; sale?: { totalPriceGp: number } };
type Submission = ["create" | "update", { shop: Dnd5eShopTerms }] | ["haggle", object] |
  ["checkout", { lines: Dnd5eShoppingLine[] }, () => void] | ["sell", { itemId: string; quantity: number; expectedItemUpdatedAt: string }];

export default function ShopDialog({ campaignId, canManage, merchants, actors, selectedId, onClose, onRefresh }: ShopContext & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reading = useRef<AbortController | undefined>(undefined);
  const writing = useRef<AbortController | undefined>(undefined);
  const [manager, setManager] = useState(canManage);
  const [actorId, setActorId] = useState(selectedId);
  const [shopId, setShopId] = useState<string>();
  const [overview, setOverview] = useState<Dnd5eInventoryOverview>();
  const [busy, setBusy] = useState<Submission[0]>();
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [notice, setNotice] = useState<{ shopId: string; openingId?: string; text: string }>();
  const actor = actors.find((hero) => hero.id === actorId) ?? actors[0];
  const forActor = !manager && actor ? actor.id : undefined;
  const base = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dnd";
  const inventoryPath = base + "/inventory" + (forActor ? "?actorId=" + encodeURIComponent(forActor) : "");
  const revision = JSON.stringify(merchants.map((item) => [item.id, item.updatedAt]));
  const read = useCallback(async () => {
    reading.current?.abort();
    const abort = new AbortController();
    reading.current = abort;
    try {
      const found = await apiGet<Dnd5eInventoryOverview>(inventoryPath, { signal: abort.signal });
      if (!abort.signal.aborted) { setOverview(found); setReadError(""); }
    } catch (err) {
      if (!abort.signal.aborted) setReadError(errorMessage(err));
    }
  }, [inventoryPath]);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => { node.close(); reading.current?.abort(); writing.current?.abort(); };
  }, []);
  useEffect(() => { void read(); }, [read, revision, manager ? undefined : actor?.updatedAt]);
  useEffect(() => {
    const resume = () => { if (document.visibilityState === "visible") void read(); };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [read]);

  const current = overview?.actor?.id === forActor ? overview : undefined;
  const options = (current?.merchants ?? []).filter((item) => manager || dndMerchantData(item)?.shop?.open !== false);
  const chosen = options.find((item) => item.id === shopId);
  const merchant = manager && shopId === "" ? undefined : chosen ?? options[0];
  const data = merchant && dndMerchantData(merchant);
  const hero = current?.actor;
  const clear = () => { setError(""); setNotice(undefined); };
  useEffect(() => { setError(""); }, [merchant?.id, data?.shop?.openingId, forActor]);
  const changeMode = (value: boolean) => {
    clear();
    setManager(value);
    if (!value && data?.shop?.open === false) setShopId(undefined);
  };
  async function submit(...[intent, payload, resetBasket]: Submission) {
    if (writing.current || !current || readError) return;
    const abort = new AbortController();
    writing.current = abort;
    setBusy(intent);
    clear();
    const shopPath = base + "/merchants" + (merchant ? "/" + encodeURIComponent(merchant.id) : "");
    const edit = intent === "create" || intent === "update";
    const path = edit ? shopPath : shopPath + "/" + intent;
    const send = (expectedMerchantUpdatedAt = merchant?.updatedAt) => {
      const body = edit
        ? { ...payload, expectedCampaignUpdatedAt: current.campaignUpdatedAt, ...(merchant && { expectedUpdatedAt: merchant.updatedAt }) }
        : { ...payload, actorId: hero!.id, expectedActorUpdatedAt: hero!.updatedAt, expectedMerchantUpdatedAt };
      const options = { idempotencyKey: opaqueMutationKey("shop:" + intent, [path, body]), signal: abort.signal };
      if (!edit) return postShopTrade<Receipt>(path, body, options);
      return (intent === "update" ? apiPatch : apiPost)<Receipt>(path, body, options);
    };
    try {
      const result = intent === "haggle" || intent === "checkout"
        ? await submitShopOrder(current, merchant!, intent === "checkout" ? payload.lines : undefined, send,
          () => apiGet<Dnd5eInventoryOverview>(inventoryPath, { signal: abort.signal }), abort.signal)
        : await send();
      if (abort.signal.aborted) return;
      resetBasket?.();
      setShopId(result.merchant.id);
      const shop = dndMerchantData(result.merchant)?.shop;
      const receipt = (text: string) => setNotice({ shopId: result.merchant.id, openingId: shop?.openingId, text });
      if (edit && !shop?.open) receipt(t("Saved and closed. Stock carries over."));
      if (intent === "checkout") receipt(t("Paid {0}. Added to {1}’s inventory.", coins(result.totalCopper!), hero!.name));
      if (result.sale) receipt(t("Returned for {0}.", coins(Math.round(result.sale.totalPriceGp * 100))));
      await read();
      if (!abort.signal.aborted) await Promise.resolve(onRefresh?.()).catch(() => {
        if (!abort.signal.aborted) setError(t("Saved. Refresh the table to see the changes."));
      });
    } catch (err) {
      if (abort.signal.aborted) return;
      if (err instanceof UnconfirmedTrade) {
        resetBasket?.();
        setError(intent === "checkout"
          ? t("Payment unconfirmed. Basket cleared. Check your purse and inventory before buying again.")
          : t("Result unconfirmed. Check your roll and inventory before trying again."));
      } else {
        setError(isStaleWriteError(err) ? t("The shop or your inventory changed. Review the updated amounts and try again.") : errorMessage(err));
      }
      await read();
    } finally {
      if (writing.current === abort) writing.current = undefined;
      if (!abort.signal.aborted) setBusy(undefined);
    }
  }
  const locked = !!busy || !!readError;
  return createPortal(<dialog ref={dialog} className="shop-dialog" aria-label={manager ? t("Manage shops") : t("Shop")}
    onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => event.stopPropagation()}>
    <div className="shop-frame">
      <header className="shop-title">
        <Store size={22} aria-hidden="true" />
        {options.length ? <select aria-label={t("Choose shop")} value={merchant?.id ?? ""} disabled={!!busy}
          onChange={(event) => { clear(); setShopId(event.target.value); }}>
          {options.map((row) => <option key={row.id} value={row.id}>{row.name}
            {manager && (dndMerchantData(row)?.shop?.open === false ? t(" · Closed") : t(" · Open"))}</option>)}
          {manager && <option value="">{t("New shop")}</option>}
        </select> : <h2>{manager ? t("New shop") : t("Shop")}</h2>}
        {manager && merchant && <button type="button" className="ghost-button" disabled={!!busy} title={t("New shop")}
          aria-label={t("New shop")} onClick={() => { clear(); setShopId(""); }}><Plus size={17} /><span>{t("New")}</span></button>}
        <button type="button" className="icon-button" aria-label={t("Refresh shop")} disabled={!!busy}
          onClick={() => { clear(); void read(); }}><RefreshCw size={16} /></button>
        <button type="button" className="icon-button" aria-label={t("Dismiss shop window")} onClick={onClose}><X size={20} /></button>
      </header>
      {canManage && <div className="shop-switch">
        <button className="ghost-button" aria-pressed={manager} disabled={!!busy} onClick={() => changeMode(true)}>{t("Manage")}</button>
        <button className="ghost-button" aria-pressed={!manager} disabled={!!busy || !actors.length || (manager && !options.some((row) => dndMerchantData(row)?.shop?.open !== false))}
          onClick={() => changeMode(false)}>{t("Shop for a hero")}</button>
      </div>}
      {!manager && actors.length > 1 && <label className="shop-hero">{t("Shopping as")}
        <select value={actor?.id} disabled={!!busy} onChange={(event) => { clear(); setActorId(event.target.value); }}>
          {actors.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>}
      {(readError || error) && <div role="alert" className="shop-notice status-bad">
        {error || readError} {readError && <button className="ghost-button" onClick={() => void read()}>{t("Retry")}</button>}
      </div>}
      {notice && notice.shopId === merchant?.id && notice.openingId === data?.shop?.openingId &&
        <div role="status" className="shop-notice">{notice.text}</div>}
      {!current ? !readError && <p className="shop-empty" role="status">{t("Loading shop…")}</p> : manager ?
        <ShopManager key={merchant?.id ?? "new"} merchant={merchant} data={data} actors={actors} campaignId={campaignId} locked={locked}
          save={(payload: { shop: Dnd5eShopTerms }) => void submit(merchant ? "update" : "create", payload)} />
        : !merchant || !data ? <p className="shop-empty" role="status">{t("The shop is closed.")}</p>
        : !hero ? <p className="shop-empty">{t("Create or claim a character to shop.")}</p>
        : <ShopCounter key={JSON.stringify([hero.id, merchant.id, data.shop?.openingId])} locked={locked} rolling={busy === "haggle"}
          data={data} merchant={merchant} hero={hero} overview={current} managing={canManage}
          offer={current.shopOffers?.find((row) => row.merchantId === merchant.id)}
          haggle={() => void submit("haggle", {})}
          buy={(lines: Dnd5eShoppingLine[], reset) => void submit("checkout", { lines }, reset)}
          sell={(item, quantity) => void submit("sell", { itemId: item.id, quantity, expectedItemUpdatedAt: item.updatedAt })} />}
    </div>
  </dialog>, document.body);
}
