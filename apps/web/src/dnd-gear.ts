import {
  dnd5eAmmunitionBundle,
  dnd5eAmmunitionCapacity,
  dnd5eAmmunitionFits,
  dnd5eInventoryCanSupply,
  dnd5eInventoryItem,
  dnd5eInventoryMetadata,
  dnd5eInventoryOwner,
  dnd5eInventoryWeapon,
  type Dnd5eInventoryPatchInput,
} from "@open-tabletop/api-contracts/dnd-gear";
import { isDndCustomLibraryItem, type Actor, type Dnd5eInventoryOverview, type Dnd5eMerchantData, type Item } from "@open-tabletop/core";

export function looseInventoryItem(item: Item, actor: Actor): boolean {
  if (item.campaignId !== actor.campaignId || item.systemId !== actor.systemId || item.actorId || ("redacted" in item && item.redacted)) return false;
  return actor.systemId !== "dnd-5e-srd" || (dnd5eInventoryItem(item) && !dnd5eInventoryOwner(item) && !isDndCustomLibraryItem(item));
}

export function gearWeapon(item: Item) {
  return Boolean(item.data.ammunition) && (dnd5eInventoryWeapon(item) || Boolean(dnd5eInventoryMetadata(item).ammunitionSourceItemId));
}

export function gearContainer(item: Item) {
  return Boolean(dnd5eInventoryMetadata(item).container || dnd5eAmmunitionCapacity(item));
}

/** List each physical item once, including malformed older imports needing repair. */
export function inventoryLayout(items: readonly Item[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const children = new Map<string, Item[]>();
  const parents = new Map<string, Item>();
  const containers: Item[] = [];
  const stacks: Item[] = [];
  const depth = new Map<string, number>();
  const ordered: Item[] = [];
  for (const item of items) {
    if (!dnd5eInventoryItem(item)) continue;
    if (gearContainer(item)) containers.push(item);
    else if (item.data.ammunition && !gearWeapon(item)) stacks.push(item);
    const parentId = dnd5eInventoryMetadata(item).parentItemId;
    const parent = parentId && byId.get(parentId);
    if (!parent) continue;
    parents.set(item.id, parent);
    const contents = children.get(parent.id) ?? [];
    contents.push(item);
    children.set(parent.id, contents);
  }
  function place(root: Item) {
    const queue = [{ item: root, level: 0 }];
    while (queue.length) {
      const { item, level } = queue.pop()!;
      if (depth.has(item.id)) continue;
      ordered.push(item);
      depth.set(item.id, level);
      const contents = children.get(item.id) ?? [];
      for (let index = contents.length - 1; index >= 0; index--) queue.push({ item: contents[index]!, level: level + 1 });
    }
  }
  for (const item of items) if (!parents.has(item.id)) place(item);
  if (depth.size !== items.length) for (const item of items) if (!depth.has(item.id)) place(item);
  return { byId, ordered, containers, stacks, parents, children, depth };
}

type Layout = ReturnType<typeof inventoryLayout>;

/** Only the current owner's matching revisions can stay interactive during a read.
 * A linked weapon checks both its own revision and the ammunition it will spend. */
export function gearReadyDuringRefresh(actor: Actor, sheetItems: readonly Item[], layout: Layout) {
  const revisions = new Map<string, string>();
  for (const item of sheetItems) {
    if (item.campaignId === actor.campaignId && item.actorId === actor.id) revisions.set(item.id, item.updatedAt);
  }
  const matches = (item?: Item) => item && item.campaignId === actor.campaignId && item.actorId === actor.id &&
    revisions.get(item.id) === item.updatedAt;
  const ready = new Set<string>();
  for (const item of layout.ordered) {
    if (!matches(item)) continue;
    const ammoId = dnd5eInventoryMetadata(item).ammunitionSourceItemId;
    if (!ammoId || matches(layout.byId.get(ammoId))) ready.add(item.id);
  }
  return ready;
}

export function canPack(layout: Layout, item: Item, container: Item) {
  if (!gearContainer(container) || !dnd5eInventoryMetadata(container).quantity || !item.actorId ||
      item.actorId !== container.actorId || item.campaignId !== container.campaignId) return false;
  if (dnd5eAmmunitionCapacity(container) && !dnd5eAmmunitionFits(container, item)) return false;
  const visited = new Set([item.id]);
  for (let current: Item | undefined = container; current; current = layout.parents.get(current.id)) {
    if (visited.has(current.id)) return false;
    visited.add(current.id);
  }
  return true;
}

export function gearDrop(layout: Layout, item: Item, target?: Item) {
  if (!dnd5eInventoryItem(item) || !layout.byId.has(item.id)) return;
  const parent = dnd5eInventoryMetadata(item).parentItemId;
  if (!target) {
    if (parent) return { item, patch: { parentItemId: null }, text: `Carrying ${item.name} directly` };
    return;
  }
  if (target.id !== parent && canPack(layout, item, target)) {
    return { item, patch: { parentItemId: target.id }, text: `Moved ${item.name} into ${target.name}` };
  }
  if (gearWeapon(target) && dnd5eInventoryCanSupply(target, item) && dnd5eInventoryMetadata(target).ammunitionSourceItemId !== item.id) {
    return { item: target, patch: { ammunitionSourceItemId: item.id }, text: `${target.name} will use ${item.name}` };
  }
}

export function merchantUnit(item: Item, merchant: Item) {
  const data = merchant.data.dnd5eMerchant as Dnd5eMerchantData | undefined;
  const entry = data?.catalog?.find((row) =>
    (merchant.id === item.data.merchantId && row.id === item.data.merchantCatalogEntryId) ||
    (item.data.compendiumId && row.compendiumEntryId === item.data.compendiumId));
  if (entry && entry.data.sellByBundle !== true) return 1;
  return dnd5eAmmunitionBundle(entry?.data ?? item.data);
}

export interface DndGearContext {
  overview: Dnd5eInventoryOverview;
  loading: boolean;
  writing: boolean;
  error?: string;
  status?: string;
  patch(item: Item, change: Dnd5eInventoryPatchInput, text: string): void;
  split(item: Item, quantity: number, parent?: Item): void;
  stash(item: Item, quantity: number): void;
  consume(item: Item): void;
  sell(item: Item, merchant: Item, quantity: number): void;
  refresh(): void;
}

export type GearLayout = Layout;
