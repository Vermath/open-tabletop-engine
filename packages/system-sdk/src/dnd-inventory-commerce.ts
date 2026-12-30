import type {
  Actor,
  Dnd5eCarryingSummary,
  Dnd5eContainerSummary,
  Dnd5eInventoryMetadata,
  Dnd5eInventoryOwnerRef,
  Dnd5eLootData,
  Dnd5eMerchantCatalogEntry,
  Dnd5eMerchantData,
  Dnd5eShopState,
  Dnd5eShopTerms,
  Dnd5ePartyStashData,
  Item,
} from "@open-tabletop/api-contracts";

import {
  type Dnd5eInventoryPatchInput,
  dnd5eCurrencyToCopper,
  dnd5eMerchantLinePrice,
  DND5E_INVENTORY_MAX_CONTAINER_DEPTH,
  DND5E_PARTY_STASH_ITEM_TYPE,
  DND5E_MERCHANT_ITEM_TYPE,
  DND5E_INVENTORY_METADATA_KEY,
  dnd5eAmmunitionBundle,
  dnd5eAmmunitionCapacity,
  dnd5eAmmunitionFits,
  dnd5eGearUses,
  dnd5eInventoryCanSupply,
  dnd5eInventoryItem,
  dnd5eInventoryItemsForOwner,
  dnd5eInventoryMetadata,
  dnd5eInventoryOwner,
  dnd5eInventoryWeapon,
  dnd5eInventorySameOwner as sameOwner
} from "@open-tabletop/api-contracts/dnd-gear";
import { dnd5eSrdCarryingCapacity, dnd5eSrdCountsAsLarger } from "./dnd-exploration-math.js";

export * from "@open-tabletop/api-contracts/dnd-gear";
export const DND5E_PARTY_STASH_DATA_KEY = "dnd5ePartyStash";
export const DND5E_MERCHANT_DATA_KEY = "dnd5eMerchant";
export const DND5E_LOOT_DATA_KEY = "dnd5eLoot";

const DND5E_SYSTEM_ID = "dnd-5e-srd";

export interface Dnd5eInventoryGraphIssue {
  code:
    | "missing_parent"
    | "foreign_parent"
    | "parent_not_container"
    | "container_cycle"
    | "container_depth"
    | "missing_ammunition"
    | "foreign_ammunition"
    | "ammunition_mismatch"
    | "ammunition_capacity";
  itemId: string;
  message: string;
}

export interface Dnd5eInventoryTransferPlan {
  sourceOwner: Dnd5eInventoryOwnerRef;
  destinationOwner: Dnd5eInventoryOwnerRef;
  updatedItems: Item[];
  createdItem?: Item;
  movedItemIds: string[];
}

function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function nonNegativeNumber(value: unknown): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number >= 0 ? number : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number > 0 ? number : undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function dnd5eInventoryItemData(item: Item, metadata: Dnd5eInventoryMetadata): Record<string, unknown> {
  const data: Record<string, unknown> = {
    ...item.data,
    quantity: metadata.quantity,
    ...(metadata.weightLb || "weightLb" in item.data ? { weightLb: metadata.weightLb } : {}),
    [DND5E_INVENTORY_METADATA_KEY]: metadata
  };
  // A cleared nested value must not fall back to an old catalog property.
  if ("capacityLb" in data) {
    if (metadata.container) data.capacityLb = metadata.container.capacityLb;
    else delete data.capacityLb;
  }
  if ("extradimensionalStorage" in data) data.extradimensionalStorage = metadata.container?.extradimensional === true;
  return data;
}

/** Catalog prices and weights are per bundle. Import quantities already count individual shots. */
export function dnd5eGearStack(data: Record<string, unknown>, quantity: number, units: "bundles" | "items" = "bundles") {
  const bundle = dnd5eAmmunitionBundle(data);
  const weight = nonNegativeNumber(data.weightLb);
  return {
    ...data,
    quantity: units === "bundles" ? quantity * bundle : quantity,
    ...(bundle > 1 && weight !== undefined ? { weightLb: weight / bundle } : {})
  };
}

/** Link only unambiguous starting grants, after the host has assigned item IDs. */
export function dnd5eStartingInventory(items: Item[]): Item[] {
  const grants = items.filter((item) => item.data.startingEquipment && item.data.ammunition);
  if (!grants.length) return items;
  return items.map((item) => {
    if (!item.data.startingEquipment || !item.data.ammunition) return item;
    const source = recordValue(item.data.startingEquipment);
    const matchingGrants = grants.filter((candidate) => {
      const grant = recordValue(candidate.data.startingEquipment);
      return source.kind === grant.kind && source.sourceId === grant.sourceId && source.packageId === grant.packageId;
    });
    if (dnd5eInventoryWeapon(item)) {
      const stacks = matchingGrants.filter((candidate) => dnd5eInventoryCanSupply(item, candidate));
      if (stacks.length === 1) return dnd5eInventoryApplyPatch(item, { ammunitionSourceItemId: stacks[0]!.id });
    } else if (dnd5eAmmunitionBundle(item.data) > 1) {
      const cases = matchingGrants.filter((candidate) => dnd5eAmmunitionCapacity(candidate) && dnd5eAmmunitionFits(candidate, item));
      const carrier = cases.length === 1 ? cases[0] : undefined;
      if (carrier && dnd5eInventoryMetadata(item).quantity <= dnd5eAmmunitionCapacity(carrier)! &&
          matchingGrants.filter((candidate) => dnd5eAmmunitionFits(carrier, candidate)).length === 1) {
        return dnd5eInventoryApplyPatch(item, { parentItemId: carrier.id });
      }
    }
    return item;
  });
}

/** Spend one linked projectile per attack attempt. Damage and follow-up rolls are independent. */
export function dnd5eAttackAmmunition(weapon: Item, items: Item[], amount = 1): Item | undefined {
  const link = dnd5eInventoryMetadata(weapon).ammunitionSourceItemId;
  if (!link) return undefined;
  const stack = items.find((candidate) => candidate.id === link);
  if (!stack || !dnd5eInventoryCanSupply(weapon, stack)) {
    throw new Error(`${weapon.name} needs a matching ammunition stack in this inventory`);
  }
  const { quantity, ammunitionSpent = 0 } = dnd5eInventoryMetadata(stack);
  if (!quantity) throw new Error(`${stack.name} is empty. Restock or choose another stack for ${weapon.name}`);
  if (!Number.isInteger(amount) || amount < 1 || amount > quantity) throw new Error("Not enough matching ammunition");
  if (ammunitionSpent + amount > 999_999) throw new Error("Resolve ammunition recovery before spending more shots");
  const metadata = { ...dnd5eInventoryMetadata(stack), quantity: quantity - amount, ammunitionSpent: ammunitionSpent + amount };
  return { ...stack, data: dnd5eInventoryItemData(stack, metadata) };
}

export function dnd5eInventoryApplyPatch(item: Item, input: Dnd5eInventoryPatchInput): Item {
  const current = dnd5eInventoryMetadata(item);
  let quantity = input.quantity === undefined ? current.quantity : input.quantity;
  if (input.ammunitionRecovery !== undefined) {
    if (input.ammunitionRecovery !== "recover" && input.ammunitionRecovery !== "forfeit") throw new Error("Choose recover or forfeit");
    if (input.quantity !== undefined || input.adjustUses !== undefined) throw new Error("Resolve ammunition recovery separately");
    if (!current.ammunitionSpent || !item.actorId) throw new Error("There are no recorded shots to resolve on this actor");
    if (input.ammunitionRecovery === "recover") quantity += Math.floor(current.ammunitionSpent / 2);
    delete current.ammunitionSpent;
  }
  const weightLb = input.weightLb === undefined ? current.weightLb : input.weightLb;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999_999) throw new Error("quantity must be an integer from 0 to 999999");
  if (!Number.isFinite(weightLb) || weightLb < 0 || weightLb > 1_000_000) throw new Error("weightLb must be from 0 to 1000000");
  const parentItemId = input.parentItemId === undefined ? current.parentItemId : input.parentItemId || undefined;
  const ammunitionSourceItemId = input.ammunitionSourceItemId === undefined ? current.ammunitionSourceItemId : input.ammunitionSourceItemId || undefined;
  const capacityLb = input.containerCapacityLb === undefined ? current.container?.capacityLb : input.containerCapacityLb ?? undefined;
  if (capacityLb !== undefined && (!Number.isFinite(capacityLb) || capacityLb <= 0 || capacityLb > 1_000_000)) {
    throw new Error("containerCapacityLb must be greater than 0 and no more than 1000000");
  }
  if (input.extradimensional === true && capacityLb === undefined) throw new Error("An extradimensional item must define containerCapacityLb");
  const metadata: Dnd5eInventoryMetadata = {
    version: 1,
    quantity,
    weightLb,
    ...(current.ammunitionSpent ? { ammunitionSpent: current.ammunitionSpent } : {}),
    ...(current.useLimit ? { useLimit: current.useLimit } : {}),
    ...(current.storage ? { storage: current.storage } : {}),
    ...(parentItemId ? { parentItemId } : {}),
    ...(capacityLb !== undefined ? { container: { capacityLb, ...(input.extradimensional ?? current.container?.extradimensional ? { extradimensional: true } : {}) } } : {}),
    ...(ammunitionSourceItemId ? { ammunitionSourceItemId } : {})
  };
  if (input.adjustUses !== undefined) {
    if (!Number.isInteger(input.adjustUses) || !input.adjustUses || Math.abs(input.adjustUses) > 999_999 || input.quantity !== undefined) {
      throw new Error("Adjust uses separately with a nonzero whole number");
    }
    const counter = dnd5eGearUses(item);
    if (!item.actorId || !current.quantity || !counter) throw new Error("This item has no available counter");
    const remaining = counter.current + input.adjustUses;
    if (remaining < 0 || remaining > counter.max) throw new Error(`${item.name} must have 0 to ${counter.max} ${counter.kind}`);
    if (counter.kind === "uses") metadata.useLimit = counter.max;
    const data = dnd5eInventoryItemData(item, metadata);
    if (counter.kind === "uses") data.uses = remaining;
    else data.charges = { ...recordValue(item.data.charges), current: remaining };
    return { ...item, data };
  }
  return { ...item, data: dnd5eInventoryItemData(item, metadata) };
}

export function dnd5eInventoryWithOwner(item: Item, owner: Dnd5eInventoryOwnerRef, options: { clearParent?: boolean } = {}): Item {
  const current = dnd5eInventoryMetadata(item);
  const metadata: Dnd5eInventoryMetadata = {
    ...current,
    ...(owner.kind === "party_stash" ? { storage: { kind: "party_stash", stashId: owner.stashId } as const } : { storage: undefined }),
    ...(options.clearParent ? { parentItemId: undefined } : {})
  };
  return {
    ...item,
    actorId: owner.kind === "actor" ? owner.actorId : undefined,
    data: dnd5eInventoryItemData(item, metadata)
  };
}

interface InventoryEntry {
  item: Item;
  metadata: Dnd5eInventoryMetadata;
  owner: Dnd5eInventoryOwnerRef | undefined;
}

function containerPath(entry: InventoryEntry, byId: Map<string, InventoryEntry>) {
  const parents: InventoryEntry[] = [];
  const seen = new Set([entry.item.id]);
  let parentId = entry.metadata.parentItemId;
  while (parentId) {
    if (seen.has(parentId)) return { parents, cycle: true };
    const parent = byId.get(parentId);
    if (!parent) break;
    parents.push(parent);
    seen.add(parentId);
    parentId = parent.metadata.parentItemId;
  }
  return { parents, cycle: false };
}

// The path used for validation also determines carrying weight and which
// contents move with a container. Visit one path at a time in inventory order.
function inspectInventory(
  items: Item[],
  visit?: (entry: InventoryEntry, parents: readonly InventoryEntry[]) => void
): Dnd5eInventoryGraphIssue[] {
  const entries = items.map((item) => ({ item, metadata: dnd5eInventoryMetadata(item), owner: dnd5eInventoryOwner(item) }));
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const issues: Dnd5eInventoryGraphIssue[] = [];
  const missileCounts = new Map<string, number>();
  for (const entry of entries) {
    const { item, metadata, owner } = entry;
    if (metadata.parentItemId) {
      const parent = byId.get(metadata.parentItemId);
      if (!parent) {
        issues.push({ code: "missing_parent", itemId: item.id, message: `${item.name} references a missing parent container` });
      } else if (item.campaignId !== parent.item.campaignId || !sameOwner(owner, parent.owner)) {
        issues.push({ code: "foreign_parent", itemId: item.id, message: `${item.name} and its parent container must share an inventory owner` });
      } else if (!parent.metadata.quantity || (!parent.metadata.container && !dnd5eAmmunitionCapacity(parent.item))) {
        issues.push({ code: "parent_not_container", itemId: item.id, message: `${parent.item.name} is not a container` });
      } else if (dnd5eAmmunitionCapacity(parent.item)) {
        if (!dnd5eAmmunitionFits(parent.item, item)) {
          issues.push({ code: "ammunition_mismatch", itemId: item.id, message: `${item.name} does not fit ${parent.item.name}` });
        }
        missileCounts.set(parent.item.id, (missileCounts.get(parent.item.id) ?? 0) + metadata.quantity);
      }
    }
    const { parents, cycle } = containerPath(entry, byId);
    if (cycle) issues.push({ code: "container_cycle", itemId: item.id, message: `${item.name} would create a container cycle` });
    else if (parents.length > DND5E_INVENTORY_MAX_CONTAINER_DEPTH) {
      issues.push({ code: "container_depth", itemId: item.id, message: `${item.name} exceeds the ${DND5E_INVENTORY_MAX_CONTAINER_DEPTH}-level container limit` });
    }
    if (metadata.ammunitionSourceItemId) {
      const ammunition = byId.get(metadata.ammunitionSourceItemId);
      if (!ammunition) {
        issues.push({ code: "missing_ammunition", itemId: item.id, message: `${item.name} references a missing ammunition stack` });
      } else if (!sameOwner(owner, ammunition.owner)) {
        issues.push({ code: "foreign_ammunition", itemId: item.id, message: `${item.name} and its ammunition must share an inventory owner` });
      } else {
        if (!dnd5eInventoryCanSupply(item, ammunition.item)) {
          issues.push({ code: "ammunition_mismatch", itemId: item.id, message: `${ammunition.item.name} does not match ${item.name}'s ammunition type` });
        }
      }
    }
    visit?.(entry, parents);
  }
  for (const [id, count] of missileCounts) {
    const { item, metadata } = byId.get(id)!;
    const capacity = dnd5eAmmunitionCapacity(item)! * metadata.quantity;
    if (count > capacity) {
      issues.push({ code: "ammunition_capacity", itemId: id, message: `${item.name} holds ${capacity} shots. Move a stack out or reduce its quantity first` });
    }
  }
  const seen = new Set<string>();
  return issues.filter(({ code, itemId }) => {
    const key = `${code}:${itemId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function dnd5eInventoryGraphIssues(items: Item[]): Dnd5eInventoryGraphIssue[] {
  return inspectInventory(items);
}

export function dnd5eInventoryAssertGraph(items: Item[]): void {
  assertValidInventory(inspectInventory(items));
}

function assertValidInventory(issues: Dnd5eInventoryGraphIssue[]): void {
  if (issues[0]) throw new Error(issues[0].message);
}

function actorCapacity(actor: Actor | undefined, gear: Item[], active: readonly string[]): { capacityLb?: number; pushDragLiftLb?: number; warnings: string[] } {
  if (!actor) return { warnings: ["Carrying capacity needs an actor or a manual capacity"] };
  const override = positiveNumber(actor.data.carryingCapacityLb);
  if (override !== undefined) return { capacityLb: override, warnings: ["Carrying capacity uses the actor's manual override"] };
  const attributes = recordValue(actor.data.attributes);
  let strength = positiveNumber(attributes.strength);
  if (strength === undefined) return { warnings: ["Strength is missing, so carrying capacity requires manual review"] };
  const warnings: string[] = [];
  for (const item of gear) {
    const score = positiveNumber(recordValue(item.data.abilityScoreSet).strength);
    if (!score || score <= strength || item.data.equipped === false || item.data.consumable || !dnd5eInventoryMetadata(item).quantity) continue;
    if ((item.data.requiresAttunement || item.data.attunementRequirement) && !active.includes(item.id)) continue;
    strength = score;
  }
  if (strength !== attributes.strength) warnings.push(`Equipped gear sets carrying Strength to ${strength}`);
  if (dnd5eSrdCountsAsLarger(actor)) warnings.push("Carrying capacity includes the actor's one-size-larger carrying trait");
  const capacity = dnd5eSrdCarryingCapacity({ ...actor, data: { ...actor.data, attributes: { ...attributes, strength } } });
  return { capacityLb: capacity.carryPounds, pushDragLiftLb: capacity.dragPounds, warnings };
}

function coinWeight(currency: unknown): number {
  const purse = recordValue(currency);
  return ["pp", "gp", "ep", "sp", "cp"].reduce((sum, coin) => sum + Math.floor(nonNegativeNumber(purse[coin]) ?? 0), 0) / 50;
}

function pounds(weight: number): number {
  return Number(weight.toFixed(8));
}

export function dnd5eInventorySummary(
  owner: Dnd5eInventoryOwnerRef,
  items: Item[],
  options: { actor?: Actor; capacityLb?: number; activeAttunedItemIds?: readonly string[]; currency?: unknown } = {}
): Dnd5eCarryingSummary {
  const owned = dnd5eInventoryItemsForOwner(items, owner);
  const contents = new Map<string, number>();
  const storage: { item: Item; container: NonNullable<Dnd5eInventoryMetadata["container"]>; depth: number }[] = [];
  let totalQuantity = 0;
  const coinWeightLb = coinWeight(options.currency ?? options.actor?.data.currency);
  let carriedWeightLb = coinWeightLb;
  const graphIssues = inspectInventory(owned, ({ item, metadata }, parents) => {
    const weight = metadata.quantity * metadata.weightLb;
    totalQuantity += metadata.quantity;
    let carried = true;
    for (const parent of parents) {
      const id = parent.item.id;
      contents.set(id, (contents.get(id) ?? 0) + weight);
      if (parent.metadata.container?.extradimensional) carried = false;
    }
    if (carried) carriedWeightLb += weight;
    if (metadata.container) storage.push({ item, container: metadata.container, depth: parents.length });
  });
  carriedWeightLb = pounds(carriedWeightLb);
  const containers: Dnd5eContainerSummary[] = storage.map(({ item, container, depth }) => {
    const contentsWeightLb = pounds(contents.get(item.id) ?? 0);
    const remaining = pounds(container.capacityLb - contentsWeightLb);
    return {
      itemId: item.id,
      name: item.name,
      capacityLb: container.capacityLb,
      contentsWeightLb,
      remainingCapacityLb: Math.max(0, remaining),
      overCapacityByLb: Math.max(0, -remaining),
      depth,
      extradimensional: container.extradimensional === true
    };
  });
  const derivedCapacity = owner.kind === "actor"
    ? actorCapacity(options.actor, owned, options.activeAttunedItemIds ?? [])
    : { capacityLb: options.capacityLb, warnings: [] as string[] };
  const capacityLb = options.capacityLb ?? derivedCapacity.capacityLb;
  const remaining = capacityLb === undefined ? undefined : pounds(capacityLb - carriedWeightLb);
  const warnings = [
    ...graphIssues.map((issue) => issue.message),
    ...derivedCapacity.warnings,
    ...containers.filter((container) => container.overCapacityByLb > 0).map((container) => `${container.name} is ${container.overCapacityByLb} lb over capacity`),
    ...containers.filter((container) => container.extradimensional).map((container) => `${container.name} uses extradimensional storage; nesting and rupture hazards require GM adjudication`)
  ];
  return {
    owner,
    itemCount: owned.length,
    totalQuantity,
    carriedWeightLb,
    ...(coinWeightLb ? { coinWeightLb } : {}),
    ...(derivedCapacity.pushDragLiftLb !== undefined && options.capacityLb === undefined ? { pushDragLiftLb: derivedCapacity.pushDragLiftLb } : {}),
    ...(capacityLb !== undefined ? { capacityLb, remainingCapacityLb: Math.max(0, remaining ?? 0) } : {}),
    overCapacityByLb: Math.max(0, -(remaining ?? 0)),
    status: capacityLb === undefined || graphIssues.length > 0 ? "manual_review" : (remaining ?? 0) < 0 ? "over_capacity" : "within_capacity",
    containers,
    warnings: [...new Set(warnings)]
  };
}

export function dnd5eInventoryTransferPlan(
  items: Item[],
  itemId: string,
  quantity: number,
  destinationOwner: Dnd5eInventoryOwnerRef,
  create: { id: string; createdAt: string; updatedAt: string },
  destinationParentItemId?: string | null,
): Dnd5eInventoryTransferPlan {
  const item = items.find((candidate) => candidate.id === itemId);
  if (!item || !dnd5eInventoryItem(item)) throw new Error("Inventory item not found");
  const sourceOwner = dnd5eInventoryOwner(item);
  if (!sourceOwner) throw new Error("Item is not in an actor inventory or party stash");
  const metadata = dnd5eInventoryMetadata(item);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > metadata.quantity) throw new Error(`quantity must be from 1 to ${metadata.quantity}`);
  const splittingHere = sameOwner(sourceOwner, destinationOwner);
  if (splittingHere) {
    if (sourceOwner.kind !== "actor" || destinationParentItemId === undefined || quantity === metadata.quantity) {
      throw new Error("To split a stack here, choose a destination and leave at least one item in the original stack");
    }
  } else if (destinationParentItemId !== undefined) throw new Error("Pack items after moving them to the new owner");
  const sourceItems = dnd5eInventoryItemsForOwner(items, sourceOwner);
  const childItems: Item[] = [];
  const issues = inspectInventory(sourceItems, (entry, parents) => {
    if (parents.some((parent) => parent.item.id === item.id)) childItems.push(entry.item);
  });
  assertValidInventory(issues);
  if (quantity < metadata.quantity && (metadata.container || dnd5eAmmunitionCapacity(item) || childItems.length > 0)) throw new Error("Containers can only be transferred with their full quantity and contents");
  if (quantity === metadata.quantity) {
    if ([item, ...childItems].some((candidate) => dnd5eInventoryMetadata(candidate).ammunitionSpent)) {
      throw new Error("Resolve ammunition recovery before moving the whole stack");
    }
    const moved = [item, ...childItems].map((candidate) => dnd5eInventoryWithOwner(candidate, destinationOwner, { clearParent: candidate.id === item.id }));
    const replacements = new Map<string, Item>();
    for (const replacement of moved) {
      if (!replacements.has(replacement.id)) replacements.set(replacement.id, replacement);
    }
    const candidateItems = items.map((candidate) => replacements.get(candidate.id) ?? candidate);
    dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner(candidateItems, sourceOwner));
    dnd5eInventoryAssertGraph(dnd5eInventoryItemsForOwner(candidateItems, destinationOwner));
    return { sourceOwner, destinationOwner, updatedItems: moved, movedItemIds: moved.map((candidate) => candidate.id) };
  }
  const updatedSource = dnd5eInventoryApplyPatch(item, { quantity: metadata.quantity - quantity });
  if (dnd5eGearUses(item)) throw new Error("Transfer the whole stack to keep its use counter intact");
  const splitMetadata: Dnd5eInventoryMetadata = { ...metadata, quantity, parentItemId: undefined, ammunitionSourceItemId: undefined, ammunitionSpent: undefined };
  if (destinationParentItemId) splitMetadata.parentItemId = destinationParentItemId;
  const createdItem = dnd5eInventoryWithOwner({ ...item, id: create.id, createdAt: create.createdAt, updatedAt: create.updatedAt, data: dnd5eInventoryItemData(item, splitMetadata) }, destinationOwner);
  if (splittingHere) dnd5eInventoryAssertGraph([...sourceItems.map((entry) => entry.id === item.id ? updatedSource : entry), createdItem]);
  return { sourceOwner, destinationOwner, updatedItems: [updatedSource], createdItem, movedItemIds: [createdItem.id] };
}

export function dnd5eCurrencyFromCopper(value: number): Record<string, number> {
  const copper = Math.max(0, Math.floor(value));
  const gp = Math.floor(copper / 100);
  const sp = Math.floor((copper % 100) / 10);
  const cp = copper % 10;
  return { gp, sp, cp };
}

export function dnd5eCurrencyAdd(value: unknown, copper: number): Record<string, number> {
  if (!Number.isInteger(copper)) throw new Error("Currency changes must use whole copper pieces");
  const next = dnd5eCurrencyToCopper(value) + copper;
  if (next < 0) throw new Error("Insufficient currency");
  return dnd5eCurrencyFromCopper(next);
}

export function dnd5ePartyStashData(item: Item): Dnd5ePartyStashData | undefined {
  if (item.type !== DND5E_PARTY_STASH_ITEM_TYPE || item.systemId !== DND5E_SYSTEM_ID || item.actorId) return undefined;
  const source = recordValue(item.data[DND5E_PARTY_STASH_DATA_KEY]);
  const name = nonEmptyString(source.name);
  if (!name) return undefined;
  const capacityLb = positiveNumber(source.capacityLb);
  return { version: 1, name, ...(capacityLb !== undefined ? { capacityLb } : {}), currency: dnd5eCurrencyFromCopper(dnd5eCurrencyToCopper(source.currency)) };
}

export function dnd5eMerchantCatalogPrices(entry: Dnd5eMerchantCatalogEntry): Dnd5eMerchantCatalogEntry {
  return {
    ...entry,
    unitPriceGp: dnd5eMerchantLinePrice(entry.unitPriceGp, 1).unitPriceGp,
    ...(entry.sellPriceGp === undefined ? {} : { sellPriceGp: dnd5eMerchantLinePrice(entry.sellPriceGp, 1).unitPriceGp }),
  };
}

function publicShopTerms(raw: Record<string, unknown>): Omit<Dnd5eShopTerms, "dc" | "bonusPerPoint"> | undefined {
  const { open, discountPercent, maxDiscountPercent, allowSales } = raw;
  if (typeof open !== "boolean" || typeof allowSales !== "boolean" ||
      typeof discountPercent !== "number" || !Number.isInteger(discountPercent) ||
      discountPercent < 0 || discountPercent > 50) return;
  if (maxDiscountPercent === undefined) return { open, discountPercent, allowSales };
  if (!discountPercent || typeof maxDiscountPercent !== "number" || !Number.isInteger(maxDiscountPercent) ||
      maxDiscountPercent <= discountPercent || maxDiscountPercent > 50) return;
  return { open, discountPercent, maxDiscountPercent, allowSales };
}

export function dnd5eShopTerms(value: unknown): Dnd5eShopTerms | undefined {
  const raw = recordValue(value);
  const terms = publicShopTerms(raw);
  const { dc, bonusPerPoint } = raw;
  if (!terms || typeof dc !== "number" || !Number.isInteger(dc) || dc < 1 || dc > 40) return;
  if (terms.maxDiscountPercent === undefined && bonusPerPoint === undefined) return { ...terms, dc };
  if (terms.maxDiscountPercent === undefined || typeof bonusPerPoint !== "number" ||
      !Number.isInteger(bonusPerPoint) || bonusPerPoint < 1 || bonusPerPoint > 50) return;
  return { ...terms, dc, bonusPerPoint };
}

// Accept the public projection as well as the full private record. A malformed
// managed shop must never fall back to an always-open legacy merchant.
function shopState(value: unknown): Dnd5eShopState | undefined {
  const raw = recordValue(value);
  const terms = raw.dc === undefined ? publicShopTerms(raw) : dnd5eShopTerms(raw);
  if (!terms) return;
  const openingId = nonEmptyString(raw.openingId);
  if (terms.open && !openingId) return;
  const shop: Dnd5eShopState = { ...terms };
  if (openingId) shop.openingId = openingId;
  if (shop.dc === undefined) return shop;
  if (!Array.isArray(raw.attempts)) return;
  shop.purchases = [];
  if (raw.purchases !== undefined && !Array.isArray(raw.purchases)) return;
  for (const row of raw.purchases ?? []) {
    const { actorId, catalogEntryId, quantity } = recordValue(row);
    if (typeof actorId !== "string" || !actorId || typeof catalogEntryId !== "string" || !catalogEntryId ||
        typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) return;
    shop.purchases.push({ actorId, catalogEntryId, quantity });
  }
  shop.attempts = [];
  for (const row of raw.attempts) {
    const { userId, actorId, rollId, formula, total, success } = recordValue(row);
    if (typeof userId !== "string" || !userId || typeof actorId !== "string" || !actorId ||
        typeof rollId !== "string" || !rollId || typeof formula !== "string" || typeof total !== "number" ||
        !Number.isSafeInteger(total) || typeof success !== "boolean" || success !== (total >= shop.dc)) return;
    shop.attempts.push({ userId, actorId, rollId, formula, total, success });
  }
  return shop;
}

export function dnd5eMerchantData(item: Item): Dnd5eMerchantData | undefined {
  if (item.type !== DND5E_MERCHANT_ITEM_TYPE || item.systemId !== DND5E_SYSTEM_ID || item.actorId) return undefined;
  const source = recordValue(item.data[DND5E_MERCHANT_DATA_KEY]);
  const name = nonEmptyString(source.name);
  const description = typeof source.description === "string" ? source.description.trim() : "";
  const buybackRate = finiteNumber(source.buybackRate);
  if (!name || buybackRate === undefined || buybackRate < 0 || buybackRate > 1 || !Array.isArray(source.catalog)) return undefined;
  const shop = shopState(source.shop);
  if (source.shop !== undefined && !shop) return;
  const catalog: Dnd5eMerchantCatalogEntry[] = [];
  const ids = new Set<string>();
  for (const raw of source.catalog) {
    const entry = recordValue(raw);
    const id = nonEmptyString(entry.id);
    const entryName = nonEmptyString(entry.name);
    const type = nonEmptyString(entry.type);
    const unitPriceGp = nonNegativeNumber(entry.unitPriceGp);
    const sellPriceGp = nonNegativeNumber(entry.sellPriceGp);
    const availableQuantity = entry.availableQuantity === undefined ? undefined : nonNegativeNumber(entry.availableQuantity);
    if (!id || ids.has(id) || !entryName || !type || unitPriceGp === undefined || (availableQuantity !== undefined && !Number.isInteger(availableQuantity))) return undefined;
    ids.add(id);
    catalog.push(dnd5eMerchantCatalogPrices({
      id,
      name: entryName,
      type,
      unitPriceGp,
      ...(sellPriceGp !== undefined ? { sellPriceGp } : {}),
      ...(availableQuantity !== undefined ? { availableQuantity } : {}),
      ...(nonEmptyString(entry.compendiumEntryId) ? { compendiumEntryId: nonEmptyString(entry.compendiumEntryId)! } : {}),
      data: recordValue(entry.data)
    }));
  }
  return {
    version: 1,
    name,
    description,
    buybackRate,
    ...(shop && { shop }),
    ...(source.currency === undefined ? {} : { currency: dnd5eCurrencyFromCopper(dnd5eCurrencyToCopper(source.currency)) }),
    catalog
  };
}

export function dnd5eAssertMerchantData(data: Dnd5eMerchantData): void {
  if (!data.name.trim() || data.name.length > 120) throw new Error("Merchant name must be 1 to 120 characters");
  if (data.description.length > 1_000) throw new Error("Merchant description must be 1000 characters or fewer");
  if (!Number.isFinite(data.buybackRate) || data.buybackRate < 0 || data.buybackRate > 1) throw new Error("buybackRate must be from 0 to 1");
  if (data.catalog.length > 200) throw new Error("Merchant catalogs support at most 200 entries");
  const ids = new Set<string>();
  for (const entry of data.catalog) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(entry.id) || ids.has(entry.id)) throw new Error("Merchant catalog entry ids must be unique URL-safe identifiers");
    ids.add(entry.id);
    if (!entry.name.trim() || entry.name.length > 160) throw new Error("Merchant catalog names must be 1 to 160 characters");
    if (!entry.type.trim() || entry.type.length > 80) throw new Error("Merchant catalog types must be 1 to 80 characters");
    if (!Number.isFinite(entry.unitPriceGp) || entry.unitPriceGp < 0 || entry.unitPriceGp > 10_000_000) throw new Error("Merchant unit prices must be from 0 to 10000000 GP");
    if (entry.sellPriceGp !== undefined && (!Number.isFinite(entry.sellPriceGp) || entry.sellPriceGp < 0 || entry.sellPriceGp > 10_000_000)) throw new Error("Merchant sell prices must be from 0 to 10000000 GP");
    if (entry.availableQuantity !== undefined && (!Number.isInteger(entry.availableQuantity) || entry.availableQuantity < 0 || entry.availableQuantity > 999_999)) throw new Error("Merchant stock must be an integer from 0 to 999999");
  }
}

export function dnd5eLootData(item: Item): Dnd5eLootData | undefined {
  const source = recordValue(item.data[DND5E_LOOT_DATA_KEY]);
  const combatId = nonEmptyString(source.combatId);
  const rewardId = nonEmptyString(source.rewardId);
  const status = source.status;
  if (!combatId || !rewardId || (status !== "available" && status !== "claimed" && status !== "assigned")) return undefined;
  return {
    version: 1,
    combatId,
    rewardId,
    status,
    ...(nonEmptyString(source.claimedByUserId) ? { claimedByUserId: nonEmptyString(source.claimedByUserId)! } : {}),
    ...(nonEmptyString(source.claimedForActorId) ? { claimedForActorId: nonEmptyString(source.claimedForActorId)! } : {}),
    ...(nonEmptyString(source.assignedByUserId) ? { assignedByUserId: nonEmptyString(source.assignedByUserId)! } : {}),
    ...(nonEmptyString(source.assignedToActorId) ? { assignedToActorId: nonEmptyString(source.assignedToActorId)! } : {}),
    ...(nonEmptyString(source.assignedAt) ? { assignedAt: nonEmptyString(source.assignedAt)! } : {})
  };
}
