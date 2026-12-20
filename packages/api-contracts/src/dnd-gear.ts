import type { Dnd5eInventoryMetadata, Dnd5eInventoryOwnerRef, Item } from "./domain-types.js";

// Use the same owner, stack and compatibility checks for drop targets, previews and commands.
export const DND5E_INVENTORY_MAX_CONTAINER_DEPTH = 5;
export const DND5E_PARTY_STASH_ITEM_TYPE = "dnd5e-party-stash";
export const DND5E_MERCHANT_ITEM_TYPE = "dnd5e-merchant";
export const DND5E_INVENTORY_METADATA_KEY = "dnd5eInventory";

const DND5E_SYSTEM_ID = "dnd-5e-srd";

export interface Dnd5eInventoryPatchInput {
  quantity?: number;
  weightLb?: number;
  parentItemId?: string | null;
  containerCapacityLb?: number | null;
  extradimensional?: boolean;
  ammunitionSourceItemId?: string | null;
  ammunitionRecovery?: "recover" | "forfeit";
  adjustUses?: number;
}

const nonInventoryTypes = new Set([
  "spell", "feat", "feature", "class-feature", "condition", "talent", "ritual", "clue",
  DND5E_PARTY_STASH_ITEM_TYPE, DND5E_MERCHANT_ITEM_TYPE
]);

export function dnd5eInventoryItem(item: Item): boolean {
  return item.systemId === DND5E_SYSTEM_ID && !nonInventoryTypes.has(item.type);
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

export function dnd5eInventorySameOwner(left: Dnd5eInventoryOwnerRef | undefined, right: Dnd5eInventoryOwnerRef | undefined): boolean {
  if (!left || !right || left.kind !== right.kind) return false;
  return left.kind === "actor"
    ? left.actorId === (right as Extract<Dnd5eInventoryOwnerRef, { kind: "actor" }>).actorId
    : left.stashId === (right as Extract<Dnd5eInventoryOwnerRef, { kind: "party_stash" }>).stashId;
}

function inventoryRecord(item: Item): Record<string, unknown> {
  return recordValue(item.data[DND5E_INVENTORY_METADATA_KEY]);
}

export function dnd5eInventoryOwner(item: Item): Dnd5eInventoryOwnerRef | undefined {
  if (item.actorId) return { kind: "actor", actorId: item.actorId };
  const storage = recordValue(inventoryRecord(item).storage);
  const stashId = storage.kind === "party_stash" ? nonEmptyString(storage.stashId) : undefined;
  return stashId ? { kind: "party_stash", stashId } : undefined;
}

export function dnd5eInventoryMetadata(item: Item): Dnd5eInventoryMetadata {
  const source = inventoryRecord(item);
  const storage = recordValue(source.storage);
  const stashId = storage.kind === "party_stash" ? nonEmptyString(storage.stashId) : undefined;
  const parentItemId = nonEmptyString(source.parentItemId);
  const ammunitionSourceItemId = nonEmptyString(source.ammunitionSourceItemId);
  const sourceContainer = recordValue(source.container);
  const ammunitionSpent = positiveNumber(source.ammunitionSpent);
  const useLimit = positiveNumber(source.useLimit);
  const legacyCapacity = positiveNumber(item.data.capacityLb);
  const capacityLb = positiveNumber(sourceContainer.capacityLb) ?? legacyCapacity;
  const quantity = Math.max(0, Math.floor(nonNegativeNumber(source.quantity) ?? nonNegativeNumber(item.data.quantity) ?? 1));
  const weightLb = nonNegativeNumber(source.weightLb) ?? nonNegativeNumber(item.data.weightLb) ?? 0;
  return {
    version: 1,
    quantity,
    weightLb,
    ...(ammunitionSpent && Number.isSafeInteger(ammunitionSpent) ? { ammunitionSpent } : {}),
    ...(useLimit && Number.isSafeInteger(useLimit) ? { useLimit } : {}),
    ...(stashId ? { storage: { kind: "party_stash", stashId } as const } : {}),
    ...(parentItemId ? { parentItemId } : {}),
    ...(capacityLb !== undefined ? { container: { capacityLb, ...(sourceContainer.extradimensional === true || item.data.extradimensionalStorage === true ? { extradimensional: true } : {}) } } : {}),
    ...(ammunitionSourceItemId ? { ammunitionSourceItemId } : {})
  };
}

export function dnd5eGearUses(item: Item) {
  const charges = recordValue(item.data.charges);
  const current = nonNegativeNumber(charges.current);
  const max = positiveNumber(charges.max);
  if (current !== undefined && max && Number.isSafeInteger(current) && Number.isSafeInteger(max)) {
    return { kind: "charges" as const, current, max, recovery: nonEmptyString(charges.recovery), formula: nonEmptyString(charges.recoveryFormula) };
  }
  const uses = nonNegativeNumber(item.data.uses);
  if (uses === undefined || !Number.isSafeInteger(uses)) return undefined;
  const limit = dnd5eInventoryMetadata(item).useLimit ?? (item.data.compendiumId === "healers-kit" ? 10 : uses);
  return { kind: "uses" as const, current: uses, max: limit };
}

export function dnd5eInventoryItemsForOwner(items: Item[], owner: Dnd5eInventoryOwnerRef): Item[] {
  return items.filter((item) => dnd5eInventoryItem(item) && dnd5eInventorySameOwner(dnd5eInventoryOwner(item), owner));
}

/** A purchase counts bundles. Stored quantities always count individual shots. */
export function dnd5eAmmunitionBundle(data: Record<string, unknown>): number {
  const amount = positiveNumber(data.amountPerPurchase);
  return nonEmptyString(data.ammunition) && amount && Number.isInteger(amount) && amount <= 999 ? amount : 1;
}

/** Quivers and bolt cases count missiles, independently of a bag's weight limit. */
export function dnd5eAmmunitionCapacity(item: Item): number | undefined {
  const capacity = positiveNumber(item.data.capacityAmmunition);
  return nonEmptyString(item.data.ammunition) && capacity && Number.isInteger(capacity) ? capacity : undefined;
}

export function dnd5eInventoryWeapon(item: Item): boolean {
  const { category, weaponKind, weaponCategory, equipmentCategory } = item.data;
  return item.type === "weapon" || category === "weapon" || equipmentCategory === "weapon" ||
    Boolean(weaponKind || weaponCategory);
}

export function dnd5eAmmunitionFits(weaponOrCase: Item, stack: Item): boolean {
  const kind = nonEmptyString(weaponOrCase.data.ammunition);
  if (!kind || kind !== nonEmptyString(stack.data.ammunition) || weaponOrCase.id === stack.id ||
      stack.campaignId !== weaponOrCase.campaignId || !dnd5eInventoryItem(weaponOrCase) || !dnd5eInventoryItem(stack) ||
      !dnd5eInventorySameOwner(dnd5eInventoryOwner(weaponOrCase), dnd5eInventoryOwner(stack)) ||
      dnd5eInventoryWeapon(stack) || dnd5eAmmunitionCapacity(stack)) return false;
  const metadata = dnd5eInventoryMetadata(stack);
  if (metadata.container || metadata.ammunitionSourceItemId) return false;
  // The SRD uses different projectiles for a sling and a firearm, both labelled "bullet".
  const { compendiumId } = weaponOrCase.data;
  if (compendiumId === "sling") return stack.data.compendiumId !== "firearm-bullets";
  return !((compendiumId === "musket" || compendiumId === "pistol") && stack.data.compendiumId === "sling-bullets");
}

export function dnd5eInventoryCanSupply(weapon: Item, stack: Item): boolean {
  // Older custom weapons may specify only ammunition and no category.
  return !dnd5eAmmunitionCapacity(weapon) && !dnd5eInventoryMetadata(weapon).container &&
    !weapon.data.amountPerPurchase && weapon.data.category !== "ammunition" && dnd5eAmmunitionFits(weapon, stack);
}
