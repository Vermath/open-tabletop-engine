import type {
  Actor,
  Combat,
  Dnd5eInventoryOverview,
  Dnd5eLootData,
  Dnd5eMerchantData,
  Item,
} from "@open-tabletop/core";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { apiGet, apiPatch, apiPost } from "./api.js";
import { isStaleWriteError, newMutationAttemptKey, opaqueMutationKey } from "./shared-mutation.js";
import { dnd5eAmmunitionBundle, dnd5eInventoryMetadata as dndInventoryMetadata } from "@open-tabletop/api-contracts/dnd-gear";
import type { DndGearContext } from "./dnd-gear.js";
import { GearSummary, StashItem } from "./dnd-gear-controls.js";

export { dndInventoryMetadata };

export interface DndInventoryCommercePanelProps {
  campaignId: string;
  actor: Actor;
  combat?: Combat;
  canUpdateActor: boolean;
  canManageCampaign: boolean;
  canManageCombat: boolean;
  revision?: string;
  renderLoadout?(gear?: DndGearContext): ReactNode;
  onChanged?(): void | Promise<void>;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function dndMerchantData(item: Item): Dnd5eMerchantData | undefined {
  const raw = record(item.data.dnd5eMerchant);
  if (raw.version !== 1 || typeof raw.name !== "string" || !Array.isArray(raw.catalog)) return undefined;
  return raw as unknown as Dnd5eMerchantData;
}

export function dndLootData(item: Item): Dnd5eLootData | undefined {
  const raw = record(item.data.dnd5eLoot);
  if (raw.version !== 1 || typeof raw.combatId !== "string" || typeof raw.rewardId !== "string" || !["available", "claimed", "assigned"].includes(String(raw.status))) return undefined;
  return raw as unknown as Dnd5eLootData;
}

export function dndCurrencyLabel(value: unknown): string {
  const currency = record(value);
  const labels = ["pp", "gp", "ep", "sp", "cp"]
    .map((denomination) => [denomination, finite(currency[denomination])] as const)
    .filter(([, amount]) => amount !== 0)
    .map(([denomination, amount]) => `${amount} ${denomination}`);
  return labels.length ? labels.join(", ") : "0 gp";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The request failed";
}

function formNumber(form: FormData, name: string, fallback: number): number {
  const value = Number(form.get(name));
  return Number.isFinite(value) ? value : fallback;
}

export function DndInventoryCommercePanel(props: DndInventoryCommercePanelProps) {
  const [overview, setOverview] = useState<Dnd5eInventoryOverview>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState("");
  const reading = useRef<AbortController | undefined>(undefined);
  const writing = useRef<AbortController | undefined>(undefined);
  const base = `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/dnd`;

  const load = useCallback(async () => {
    reading.current?.abort();
    const request = new AbortController();
    reading.current = request;
    setLoading(true);
    setLoadError("");
    try {
      const result = await apiGet<Dnd5eInventoryOverview>(
        `${base}/inventory?actorId=${encodeURIComponent(props.actor.id)}`,
        { signal: request.signal },
      );
      if (!request.signal.aborted) setOverview(result);
    } catch (error) {
      if (request.signal.aborted) return;
      setOverview(undefined);
      setLoadError(errorText(error));
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [base, props.actor.id]);

  useEffect(() => () => {
    reading.current?.abort();
    writing.current?.abort();
  }, []);

  useEffect(() => {
    void load();
  }, [load, props.actor.updatedAt, props.revision]);

  const mutate = useCallback(async (key: string, success: string, request: (signal: AbortSignal) => Promise<unknown>) => {
    if (writing.current) return;
    const write = new AbortController();
    writing.current = write;
    setBusy(key);
    setStatus("");
    setFailure("");
    try {
      await request(write.signal);
      if (write.signal.aborted) return;
      setStatus(success);
      await load();
      if (!write.signal.aborted) await props.onChanged?.();
    } catch (error) {
      if (write.signal.aborted) return;
      if (isStaleWriteError(error)) {
        setFailure("Inventory changed elsewhere. Check the latest counts before trying again.");
        await load();
      } else {
        setFailure(errorText(error));
      }
    } finally {
      if (write === writing.current) writing.current = undefined;
      if (!write.signal.aborted) setBusy("");
    }
  }, [load, props.onChanged]);

  if (!overview) return (
    <>
      {props.renderLoadout?.()}
      <section className="operator-section" aria-label="D&D inventory and commerce">
        {loading ? <p role="status">Loading inventory and commerce…</p> : (
          <>
            {status && <p role="status">{status}</p>}
            <p className="status-bad" role="alert">Could not load inventory: {loadError}</p>
            <button className="ghost-button" type="button" onClick={() => void load()}>Retry</button>
          </>
        )}
      </section>
    </>
  );

  const actor = overview.actor ?? props.actor;
  const stash = overview.partyStash;
  const campaignRevision = overview.campaignUpdatedAt;

  const patch: DndGearContext["patch"] = (item, change, text) => {
    const body = { ...change, expectedUpdatedAt: item.updatedAt, expectedOwnerUpdatedAt: actor.updatedAt };
    void mutate(item.id, text, (signal) => apiPatch(
      `${base}/inventory/items/${encodeURIComponent(item.id)}`, body,
      { signal, idempotencyKey: opaqueMutationKey("inventory:change", [item.id, body]) },
    ));
  };

  function moveStack(item: Item, body: object, success: string) {
    void mutate(item.id, success, (signal) => apiPost(
      `${base}/inventory/items/${encodeURIComponent(item.id)}/transfer`, body,
      { signal, idempotencyKey: opaqueMutationKey("inventory:move", [item.id, body]) },
    ));
  }

  function transfer(item: Item, quantity: number) {
    if (!stash) return;
    const storing = Boolean(item.actorId);
    moveStack(item, {
      quantity, destination: storing ? { kind: "party_stash", stashId: stash.id } : { kind: "actor", actorId: actor.id },
      expectedUpdatedAt: item.updatedAt, expectedSourceUpdatedAt: storing ? actor.updatedAt : stash.updatedAt,
      expectedDestinationUpdatedAt: storing ? stash.updatedAt : actor.updatedAt,
    }, `Moved ${quantity} × ${item.name} to ${storing ? stash.name : actor.name}`);
  }

  function split(item: Item, quantity: number, parent?: Item) {
    moveStack(item, {
      quantity, destination: { kind: "actor", actorId: actor.id }, destinationParentItemId: parent?.id ?? null,
      expectedUpdatedAt: item.updatedAt, expectedSourceUpdatedAt: actor.updatedAt, expectedDestinationUpdatedAt: actor.updatedAt,
    }, `Split off ${quantity} × ${item.name}${parent ? " into " + parent.name : ""}`);
  }

  function consumeAmmunition(item: Item) {
    const ammunitionId = dndInventoryMetadata(item).ammunitionSourceItemId;
    const ammunition = overview?.actorItems.find((candidate) => candidate.id === ammunitionId);
    if (!ammunition) return;
    const body = { ammunitionItemId: ammunition.id, amount: 1, expectedUpdatedAt: item.updatedAt, expectedAmmunitionUpdatedAt: ammunition.updatedAt, expectedActorUpdatedAt: actor.updatedAt };
    void mutate(item.id, `Spent one shot from ${ammunition.name}`, (signal) => apiPost(
      `${base}/inventory/items/${encodeURIComponent(item.id)}/consume-ammunition`, body,
      { signal, idempotencyKey: opaqueMutationKey("inventory:shot", [item.id, body]) },
    ));
  }

  function createStash() {
    void mutate("create-stash", "Party stash created", (signal) => apiPost(
      `${base}/party-stash`,
      { name: "Party Stash", expectedCampaignUpdatedAt: campaignRevision },
      { signal, idempotencyKey: newMutationAttemptKey("web-dnd-create-stash") },
    ));
  }

  function createMerchant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("merchantName") ?? "").trim();
    const tracksCurrency = form.get("tracksCurrency") === "on";
    if (!name) return;
    void mutate("create-merchant", `${name} created`, (signal) => apiPost(
      `${base}/merchants`,
      { name, catalog: [], ...(tracksCurrency ? { currency: { gp: 0 } } : {}), expectedCampaignUpdatedAt: campaignRevision },
      { signal, idempotencyKey: newMutationAttemptKey("web-dnd-create-merchant") },
    ));
  }

  function buy(merchant: Item, catalogEntryId: string) {
    void mutate(`buy-${merchant.id}-${catalogEntryId}`, "Purchase complete", (signal) => apiPost(
      `${base}/merchants/${encodeURIComponent(merchant.id)}/buy`,
      { actorId: actor.id, catalogEntryId, quantity: 1, expectedActorUpdatedAt: actor.updatedAt, expectedMerchantUpdatedAt: merchant.updatedAt },
      { signal, idempotencyKey: newMutationAttemptKey("web-dnd-buy") },
    ));
  }

  function sell(item: Item, merchant: Item, quantity: number) {
    const body = { actorId: actor.id, itemId: item.id, quantity, expectedActorUpdatedAt: actor.updatedAt, expectedMerchantUpdatedAt: merchant.updatedAt, expectedItemUpdatedAt: item.updatedAt };
    void mutate(item.id, `Sold ${quantity} × ${item.name}`, (signal) => apiPost(
      `${base}/merchants/${encodeURIComponent(merchant.id)}/sell`, body,
      { signal, idempotencyKey: opaqueMutationKey("inventory:sell", [merchant.id, body]) },
    ));
  }

  function recordLoot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stash || !props.combat) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("lootName") ?? "").trim();
    if (!name) return;
    void mutate("record-loot", `${name} added to combat loot`, (signal) => apiPost(
      `/api/v1/combats/${encodeURIComponent(props.combat!.id)}/dnd/loot`,
      { stashId: stash.id, items: [{ name, type: String(form.get("lootType") ?? "gear"), quantity: Math.max(1, Math.floor(formNumber(form, "lootQuantity", 1))), weightLb: Math.max(0, formNumber(form, "lootWeightLb", 0)) }], expectedUpdatedAt: props.combat!.updatedAt, expectedStashUpdatedAt: stash.updatedAt },
      { signal, idempotencyKey: newMutationAttemptKey("web-dnd-record-loot") },
    ));
  }

  function claimLoot(item: Item) {
    if (!stash) return;
    void mutate(`claim-${item.id}`, `${item.name} claimed for ${actor.name}`, (signal) => apiPost(
      `${base}/loot/${encodeURIComponent(item.id)}/claim`,
      { actorId: actor.id, expectedUpdatedAt: item.updatedAt, expectedStashUpdatedAt: stash.updatedAt, expectedActorUpdatedAt: actor.updatedAt },
      { signal, idempotencyKey: newMutationAttemptKey("web-dnd-claim") },
    ));
  }

  function resolveLoot(item: Item, action: "assign" | "release") {
    if (!stash) return;
    void mutate(`${action}-${item.id}`, action === "assign" ? `${item.name} assigned` : `${item.name} released`, (signal) => apiPost(
      `${base}/loot/${encodeURIComponent(item.id)}/assignment`,
      { action, actorId: actor.id, expectedUpdatedAt: item.updatedAt, expectedStashUpdatedAt: stash.updatedAt, expectedActorUpdatedAt: actor.updatedAt },
      { signal, idempotencyKey: newMutationAttemptKey(`web-dnd-${action}`) },
    ));
  }

  const gear = { overview, loading, writing: Boolean(busy), status, error: failure, patch, split, stash: transfer, consume: consumeAmmunition, sell, refresh: load };

  return (
    <>
      {props.renderLoadout ? props.renderLoadout(gear) : <GearSummary gear={gear} />}
    <section className="operator-section dnd-inventory-commerce" aria-label="D&D inventory and commerce">
      <div className="operator-heading">
        <div className="section-title">Party &amp; trade</div>
        <strong>{dndCurrencyLabel(actor.data.currency)}</strong>
      </div>
      {overview.warnings.map((warning) => <p className="status-warn" key={warning}>{warning}</p>)}

      <details open>
        <summary>Party stash</summary>
        {!stash ? (
          props.canManageCampaign ? <button className="ghost-button" type="button" disabled={!overview.campaignUpdatedAt || busy !== ""} onClick={createStash}>Create party stash</button> : <p className="empty-state compact">A GM has not created a party stash.</p>
        ) : (
          <>
            <div className="metric-row"><span>{stash.name}</span><strong>{overview.partyStashItems.length} items</strong></div>
            {overview.partyStashSummary && <div className="metric-row"><span>Stored weight</span><strong>{overview.partyStashSummary.carriedWeightLb.toFixed(2)} lb</strong></div>}
            {overview.partyStashItems.filter((item) => !dndLootData(item)).map((item) => (
              <StashItem key={item.id} item={item} gear={gear} canTake={props.canManageCampaign && props.canUpdateActor} />
            ))}
          </>
        )}
      </details>

      <details>
        <summary>Merchants ({overview.merchants.length})</summary>
        {overview.merchants.map((merchant) => {
          const data = dndMerchantData(merchant);
          if (!data) return null;
          return <article className="inventory-commerce-card" key={merchant.id}><div className="operator-heading"><strong>{merchant.name}</strong><span>{data.currency ? dndCurrencyLabel(data.currency) : "Manual liquidity"}</span></div>{data.description && <p>{data.description}</p>}{data.catalog.length === 0 ? <p className="empty-state compact">No catalog entries.</p> : data.catalog.map((entry) => <div className="operator-row" key={entry.id}><span>{entry.name}{entry.data.sellByBundle === true ? ` × ${dnd5eAmmunitionBundle(entry.data)}` : ""} — {entry.unitPriceGp} gp{entry.availableQuantity !== undefined ? ` (${entry.availableQuantity} available)` : ""}</span><button className="ghost-button small" type="button" disabled={!props.canUpdateActor || busy !== "" || entry.availableQuantity === 0} onClick={() => buy(merchant, entry.id)}>Buy one</button></div>)}</article>;
        })}
        {props.canManageCampaign && <form className="inventory-create-form" onSubmit={createMerchant}><label>Merchant name<input name="merchantName" required maxLength={120} /></label><label className="checkbox-row"><input name="tracksCurrency" type="checkbox" /> Track merchant cash</label><button className="ghost-button" type="submit" disabled={!overview.campaignUpdatedAt || busy !== ""}>Create merchant</button></form>}
      </details>

      <details open>
        <summary>Combat loot ({overview.lootItems.length})</summary>
        {overview.lootItems.length === 0 && <p className="empty-state compact">No typed loot is waiting in the party stash.</p>}
        {overview.lootItems.map((item) => {
          const loot = dndLootData(item);
          if (!loot) return null;
          return <div className="operator-row" key={item.id}><span><strong>{item.name}</strong> — {loot.status}</span><div className="button-row">{loot.status === "available" && <button className="ghost-button small" type="button" disabled={!props.canUpdateActor || busy !== ""} onClick={() => claimLoot(item)}>Claim</button>}{loot.status === "claimed" && props.canManageCampaign && props.canManageCombat && <button className="ghost-button small" type="button" disabled={busy !== ""} onClick={() => resolveLoot(item, "assign")}>Assign</button>}{loot.status === "claimed" && <button className="ghost-button small" type="button" disabled={busy !== ""} onClick={() => resolveLoot(item, "release")}>Release</button>}</div></div>;
        })}
        {stash && props.combat && props.canManageCampaign && props.canManageCombat && <form className="inventory-create-form" onSubmit={recordLoot}><label>Loot name<input name="lootName" required maxLength={160} /></label><label>Type<input name="lootType" defaultValue="gear" required /></label><label>Quantity<input name="lootQuantity" type="number" min={1} step={1} defaultValue={1} /></label><label>Weight (lb)<input name="lootWeightLb" type="number" min={0} step="0.01" defaultValue={0} /></label><button className="ghost-button" type="submit" disabled={busy !== ""}>Record combat loot</button></form>}
      </details>
    </section>
    </>
  );
}
