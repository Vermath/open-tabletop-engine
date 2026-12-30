import type { Actor, Dnd5eMerchantData, Item } from "@open-tabletop/core";
import { Store } from "lucide-react";
import { lazy, useState } from "react";
import { DeferredPanel } from "./deferred-panels.js";
import { t } from "./i18n.js";

const ShopDialog = lazy(() => import("./shop-dialog.js"));

export interface ShopContext {
  campaignId: string;
  merchants: Item[];
  actors: Actor[];
  selectedId?: string;
  canManage: boolean;
  onRefresh?(): void | Promise<void>;
}

export function dndMerchantData(item: Item): Dnd5eMerchantData | undefined {
  const raw = item.data.dnd5eMerchant as Partial<Dnd5eMerchantData> | undefined;
  if (raw?.version !== 1 || typeof raw.name !== "string" || !Array.isArray(raw.catalog)) return;
  return raw as Dnd5eMerchantData;
}

export function ShopLauncher({ inline, ...props }: ShopContext & { inline?: boolean }) {
  const [shown, setShown] = useState(false);
  const active = props.merchants.filter((row) => {
    const data = dndMerchantData(row);
    return data && data.shop?.open !== false;
  });
  const label = props.canManage ? t("Shops") : t("Shop");
  const title = active.length && !props.canManage ? t("Shop at {0}", active.map((item) => item.name).join(", ")) : t("Manage shops");
  return <>
    {(props.canManage || active.length > 0) && <button type="button" className="ghost-button shop-launcher" title={title}
      aria-haspopup="dialog" aria-label={props.canManage ? t("Manage shops") : title}
      data-open={active.length > 0 || undefined} onClick={() => setShown(true)}>
      <Store size={17} aria-hidden="true" /><span>{inline ? (props.canManage ? t("Manage shops") : title) : label}</span>
    </button>}
    {shown && <DeferredPanel label={label} compact onDismiss={() => setShown(false)}>
      <ShopDialog {...props} onClose={() => setShown(false)} />
    </DeferredPanel>}
  </>;
}
