import {
  dnd5eAmmunitionCapacity, dnd5eGearUses, dnd5eInventoryCanSupply,
  dnd5eInventoryMetadata as metadata, type Dnd5eInventoryPatchInput,
} from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, Item } from "@open-tabletop/core";
import { useState, type FormEvent } from "react";
import { canPack, gearContainer, gearDrop, gearWeapon, merchantUnit, type DndGearContext, type GearLayout } from "./dnd-gear.js";
import "./dnd-gear.css";

function pounds(value: number) {
  return `${Number(value.toFixed(3))} lb`;
}

export function GearSummary({ gear }: { gear: DndGearContext }) {
  const { actorSummary: summary, attunement } = gear.overview;
  return (
    <section className="inventory-capacity" aria-label="Carrying capacity">
      {summary && <>
        <div className="metric-row">
          <span>Carried weight</span>
          <strong>{pounds(summary.carriedWeightLb)}{summary.capacityLb !== undefined && ` / ${pounds(summary.capacityLb)}`}</strong>
        </div>
        {summary.capacityLb !== undefined && (
          <meter aria-label="Weight against carrying capacity" min={0} max={Math.max(summary.capacityLb, 1)}
            value={Math.min(summary.carriedWeightLb, summary.capacityLb)}>{pounds(summary.carriedWeightLb)}</meter>
        )}
        <div className="admin-meta">
          {summary.coinWeightLb !== undefined && <span>Includes {pounds(summary.coinWeightLb)} in coins</span>}
          {summary.pushDragLiftLb !== undefined && <span>Push, drag or lift up to {pounds(summary.pushDragLiftLb)}</span>}
        </div>
        {summary.overCapacityByLb > 0 && <p className="status-bad" role="alert">
          Over by {pounds(summary.overCapacityByLb)}. Move weight to the party stash or another character.
          {summary.pushDragLiftLb !== undefined && (summary.carriedWeightLb > summary.pushDragLiftLb
            ? " This also exceeds the push and drag limit."
            : " Pushing or dragging this weight limits speed to 5 feet. Adjust movement manually.")}
        </p>}
        {summary.warnings.map((warning) => <p className="status-warn" key={warning}>{warning}</p>)}
      </>}
      {attunement && <>
        <div className="metric-row">
          <span>Attunement</span>
          <strong>{attunement.activeAttunedItemIds.length} / {attunement.limit} active</strong>
        </div>
        {attunement.inactiveAttunedItemIds.length > 0 && <p className="status-warn">{attunement.inactiveAttunedItemIds.length} inactive above the limit.</p>}
        {attunement.overrideReason && <small>GM ruling • {attunement.overrideReason}</small>}
      </>}
      <div className="operator-row">
        <small>Drag a stack onto a bag, quiver or weapon. Or use Manage on the item.</small>
        <button className="ghost-button small" type="button" disabled={gear.loading || gear.writing} onClick={gear.refresh}>Refresh inventory</button>
      </div>
      {gear.status && <p role="status" className="status-good">{gear.status}</p>}
      {gear.error && <p role="alert" className="status-bad">{gear.error}</p>}
    </section>
  );
}

function transferCount(item: Item, form: FormData) {
  return Number(form.get("count") ?? metadata(item).quantity);
}

function StackAmount({ item }: { item: Item }) {
  const { quantity } = metadata(item);
  if (gearContainer(item)) return <small>Moves with all contents</small>;
  if (dnd5eGearUses(item) || quantity < 2) return null;
  return <label>How many
    <input aria-label={`Move quantity of ${item.name}`} name="count" type="number" required min={1} max={quantity} step={1} defaultValue={quantity} />
  </label>;
}

export function StashItem({ item, gear, canTake }: { item: Item; gear: DndGearContext; canTake: boolean }) {
  const { quantity, parentItemId } = metadata(item);
  const parent = parentItemId && gear.overview.partyStashItems.find((candidate) => candidate.id === parentItemId);
  return (
    <div className="operator-row gear-stash">
      <span>{item.name} × {quantity}{parent && <small> in {parent.name}</small>}</span>
      {canTake && quantity > 0 && (
        <form key={item.updatedAt} className="gear-inline" onSubmit={(event) => {
          event.preventDefault();
          gear.stash(item, transferCount(item, new FormData(event.currentTarget)));
        }}>
          <StackAmount item={item} />
          <button type="submit" className="ghost-button small" disabled={gear.loading || gear.writing}>Take</button>
        </form>
      )}
    </div>
  );
}

interface GearProps {
  item: Item;
  layout: GearLayout;
  gear: DndGearContext;
  disabled: boolean;
  attuned: boolean;
  canSpend: boolean;
  recipients: Actor[];
  give(target: Actor, quantity: number): void;
}

function GearDetails({ gear, item, layout, attuned, recipients, give }: GearProps) {
  const values = metadata(item);
  const ammoCase = dnd5eAmmunitionCapacity(item);
  const containers = layout.containers.filter((container) => canPack(layout, item, container));
  const sources = gearWeapon(item) ? layout.stacks.filter((stack) => dnd5eInventoryCanSupply(item, stack)) : [];
  const { partyStash } = gear.overview;
  // Managed shops calculate eligible returns and show the actual refund in the shop.
  const merchants = gear.overview.merchants.filter((entry) => !(entry.data.dnd5eMerchant as { shop?: unknown })?.shop);
  const canSplit = values.quantity > 1 && !gearContainer(item) && !dnd5eGearUses(item);
  const [count, setCount] = useState(String(values.quantity));
  const [inside, setInside] = useState(values.parentItemId ?? "");
  const parent = layout.byId.get(inside);
  const move = gearDrop(layout, item, parent);
  const splitting = canSplit && Number(count) < values.quantity;
  const [merchantId, setMerchantId] = useState("");
  const merchant = merchants.find((candidate) => candidate.id === merchantId) ?? merchants[0];
  const saleCount = merchant && merchantUnit(item, merchant);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const patch: Dnd5eInventoryPatchInput = { quantity: Number(form.get("quantity")), weightLb: Number(form.get("weightLb")) };
    if (form.has("capacity")) {
      patch.containerCapacityLb = Number(form.get("capacity")) || null;
      patch.extradimensional = form.has("extradimensional");
    }
    gear.patch(item, patch, `${item.name} updated`);
  }

  return <>
    {(containers.length > 0 || values.parentItemId || canSplit) && <form className="inventory-item-editor" onSubmit={(event) => {
      event.preventDefault();
      if (inside && !parent) return;
      if (splitting) gear.split(item, Number(count), parent);
      else if (move) gear.patch(move.item, move.patch, move.text);
    }}>
      <label>Pack inside
        <select aria-label={`Pack ${item.name} inside`} value={inside} onChange={(event) => setInside(event.target.value)}>
          <option value="">Carried directly</option>
          {containers.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      {canSplit && <label>How many
        <input aria-label={`Pack quantity of ${item.name}`} type="number" required min={1} max={values.quantity}
          step={1} value={count} onChange={(event) => setCount(event.target.value)} />
      </label>}
      <button className="ghost-button small" type="submit" disabled={Boolean(inside && !parent) || (!splitting && !move)}>
        {splitting ? "Split stack" : inside ? "Pack item" : "Unpack item"}
      </button>
      {splitting && Boolean(item.data.ammunition) && <small>Weapon links and spent shots stay with the original stack.</small>}
    </form>}
    {gearWeapon(item) && <>
      <label>Ammunition for attacks
        <select aria-label={`Ammunition for ${item.name}`} value={values.ammunitionSourceItemId ?? ""} onChange={(event) => {
          const id = event.target.value;
          gear.patch(item, { ammunitionSourceItemId: id || null }, id ? `${item.name} linked to ${layout.byId.get(id)?.name}` : `${item.name} ammunition unlinked`);
        }}>
          <option value="">Track manually</option>
          {sources.map((stack) => <option key={stack.id} value={stack.id}>{stack.name} × {metadata(stack).quantity}{layout.parents.get(stack.id) ? ` in ${layout.parents.get(stack.id)?.name}` : ""}</option>)}
        </select>
      </label>
      <small>{!sources.length ? "Add matching ammunition to link an attack." : "An attack that spends resources uses one linked shot. Roll damage without spending another."}</small>
    </>}
    <form className="inventory-item-editor" onSubmit={save}>
      <label>Quantity
        <input name="quantity" aria-label={`${item.name} quantity`} type="number" required min={attuned ? 1 : 0} max={999999} step={1} defaultValue={values.quantity} />
      </label>
      <label>Weight each (lb)
        <input name="weightLb" required type="number" min={0} max={1000000} step="any" defaultValue={values.weightLb} />
      </label>
      {!ammoCase && !item.data.ammunition && <>
        <label>Bag capacity (lb)
          <input name="capacity" type="number" placeholder="No storage" min={0.001} max={1000000} step="any" defaultValue={values.container?.capacityLb ?? ""} />
        </label>
        <label className="checkbox-row"><input name="extradimensional" type="checkbox" defaultChecked={values.container?.extradimensional} /> Extradimensional</label>
      </>}
      <button className="ghost-button small" type="submit">Save item</button>
    </form>
    {!attuned && values.quantity > 0 && (partyStash || recipients.length > 0) && (
      <form className="inventory-item-editor" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const quantity = transferCount(item, form);
        const target = recipients.find((candidate) => candidate.id === form.get("destination"));
        if (target) give(target, quantity);
        else if (partyStash && form.get("destination") === "stash") gear.stash(item, quantity);
      }}>
        <label>Move to
          <select name="destination" required aria-label={`Give ${item.name} to actor or stash`} defaultValue="">
            <option value="" disabled>Choose destination</option>
            {partyStash && <option value="stash">Party stash</option>}
            {recipients.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
          </select>
        </label>
        <StackAmount item={item} />
        <button className="ghost-button small" type="submit">Move</button>
      </form>
    )}
    {!attuned && merchant && saleCount && values.quantity > 0 && <div className="gear-inline">
      <label>Sell to
        <select value={merchant.id} onChange={(event) => setMerchantId(event.target.value)}>
          {merchants.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <button className="ghost-button small" type="button" disabled={values.quantity < saleCount} onClick={() => gear.sell(item, merchant, saleCount)}>Sell {saleCount}</button>
    </div>}
    {attuned && <small>Unattune this item before giving it away or selling it.</small>}
  </>;
}

export function GearControls(props: GearProps) {
  const { gear, item, layout, disabled, canSpend, attuned } = props;
  const [open, setOpen] = useState(false);
  const values = metadata(item);
  const parent = layout.parents.get(item.id);
  const ammo = values.ammunitionSourceItemId && layout.byId.get(values.ammunitionSourceItemId);
  const counter = dnd5eGearUses(item);
  const limit = dnd5eAmmunitionCapacity(item);
  const bag = values.container && gear.overview.actorSummary?.containers.find((entry) => entry.itemId === item.id);
  const spent = values.ammunitionSpent ?? 0;
  const recovered = Math.floor(spent / 2);
  const amount = values.quantity;
  const stack = !counter && !gearWeapon(item) && !gearContainer(item) &&
    (item.data.consumable === true || item.type === "consumable" || item.type === "loot" || Boolean(item.data.ammunition) || amount !== 1);
  return (
    <div className="gear-controls">
      <div className="admin-meta">
        <span>{amount} × {pounds(values.weightLb)}</span>
        {parent && <span>In {parent.name}</span>}
        {bag && <span className={bag.overCapacityByLb ? "status-bad" : undefined}>{pounds(bag.contentsWeightLb)} / {pounds(bag.capacityLb)} {bag.extradimensional ? "extradimensional" : "inside"}</span>}
        {limit && <span>{(layout.children.get(item.id) ?? []).reduce((count, stack) => count + metadata(stack).quantity, 0)} / {limit * amount} shots inside</span>}
        {counter && <span>{counter.current} / {counter.max} {counter.kind}</span>}
        {gearWeapon(item) && <span>{ammo ? `${metadata(ammo).quantity} shots from ${ammo.name}` : "Manual ammunition"}</span>}
      </div>
      <div className="button-row">
        {counter && <>
          <button type="button" className="ghost-button small" disabled={disabled || !canSpend || !amount || !counter.current}
            onClick={() => gear.patch(item, { adjustUses: -1 }, `Spent one from ${item.name}`)}>Use 1 {counter.kind === "charges" ? "charge" : "use"}</button>
          <button type="button" className="ghost-button small" disabled={disabled || !amount || counter.current >= counter.max}
            onClick={() => gear.patch(item, { adjustUses: 1 }, `Restored one to ${item.name}`)}>Restore 1</button>
        </>}
        {stack && <>
          <button type="button" className="ghost-button small" disabled={disabled || !canSpend || amount <= (attuned ? 1 : 0)} onClick={() =>
            gear.patch(item, { quantity: amount - 1 }, `${item.name} updated • ${amount - 1} left`)}>Spend one</button>
          <button type="button" className="ghost-button small" disabled={disabled || amount >= 999999} onClick={() =>
            gear.patch(item, { quantity: amount + 1 }, `${item.name} updated • ${amount + 1} in stock`)}>Add one</button>
        </>}
        {ammo && <button type="button" className="ghost-button small" disabled={disabled || !amount || !metadata(ammo).quantity}
          onClick={() => gear.consume(item)}>Record manual shot</button>}
        <button type="button" className="ghost-button small" aria-label={`Manage ${item.name}`} aria-expanded={open}
          onClick={() => setOpen((value) => !value)}>{open ? "Close" : "Manage"}</button>
      </div>
      {counter?.recovery && <small>Recovery • {counter.formula} {counter.recovery}</small>}
      {spent > 0 && <div className="gear-recovery">
        <small>{spent} shots spent. After combat, search for 1 minute to recover half, rounded down.</small>
        <div className="button-row">
          {recovered > 0 && <button type="button" className="ghost-button small" disabled={disabled} onClick={() =>
            gear.patch(item, { ammunitionRecovery: "recover" }, `Recovered ${recovered} shots`)}>Recover {recovered} after search</button>}
          <button type="button" className="ghost-button small" disabled={disabled} onClick={() =>
            gear.patch(item, { ammunitionRecovery: "forfeit" }, "Shot count cleared without recovery")}>Clear without recovery</button>
        </div>
      </div>}
      {open && <fieldset disabled={disabled || gear.loading} className="gear-details">
        <legend>Manage {item.name}</legend>
        <GearDetails key={item.updatedAt} {...props} />
      </fieldset>}
    </div>
  );
}
