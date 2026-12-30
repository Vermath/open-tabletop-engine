import { dndRuleDamageTypes } from "./dnd-table-rules.js";
import type { Dnd5eMerchantCatalogEntry, Dnd5eMerchantData, Dnd5eShopState, Actor, Dnd5eInventoryMetadata, Dnd5eInventoryOwnerRef, Item } from "./domain-types.js";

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

export interface Dnd5eEndPotionEffect {
  id: string;
  expectedUserId: string;
  /** Required to clear an Invisible condition mirrored on the live tracker. */
  expectedCombatUpdatedAt?: string;
  confirm: true;
}

const timedPotions = {
  "potion-of-invisibility": { name: "Potion of Invisibility", duration: "1 hour", rounds: 600 },
  "potion-of-invulnerability": { name: "Potion of Invulnerability", duration: "1 minute", rounds: 10 },
  "potion-of-resistance": { name: "Potion of Resistance", duration: "1 hour", rounds: 600 },
} as const;

export type Dnd5eTimedPotionId = keyof typeof timedPotions;

function timedPotionId(value: unknown): value is Dnd5eTimedPotionId {
  return typeof value === "string" && Object.hasOwn(timedPotions, value);
}

export function dnd5eTimedPotionId(item: Item) {
  const data = item.data;
  const id = data.compendiumId;
  if (item.systemId === DND5E_SYSTEM_ID && item.type === "item" && data.magicItemCategory === "potion" &&
      data.consumable === true && timedPotionId(id) && data.duration === timedPotions[id].duration) return id;
}

/** Only named, host-tracked potion effects can be ended by the drink command.
 * Never infer ownership from a translated label or from a live item's name. */
export function dnd5ePotionEffect(value: unknown) {
  const effect = recordValue(value);
  const { id, srdPotionId, rollId, resistance, conditionIds, ownedConditionIds } = effect;
  if (!timedPotionId(srdPotionId) || typeof id !== "string" || !id || typeof rollId !== "string" ||
      !rollId.startsWith("item-") || !rollId.endsWith("-effect") || effect.concentration ||
      effect.duration !== timedPotions[srdPotionId].duration) return;
  let benefit: string;
  if (srdPotionId === "potion-of-invisibility") {
    if (!Array.isArray(conditionIds) || conditionIds.length !== 1 || conditionIds[0] !== "invisible" ||
        !Array.isArray(ownedConditionIds) || ownedConditionIds.some(row => row !== "invisible")) return;
    benefit = "Invisible";
  } else {
    if (ownedConditionIds || conditionIds || !Array.isArray(resistance) || resistance.length !== 1) return;
    const type = resistance[0];
    if (srdPotionId === "potion-of-invulnerability" ? type !== "all" : !dndRuleDamageTypes.includes(type)) return;
    benefit = type === "all" ? "Resistance to all damage types" : "Resistance to " + type;
  }
  return {
    id, srdPotionId, ...timedPotions[srdPotionId], benefit,
    combatId: nonEmptyString(effect.potionCombatId), expiresAtRound: positiveNumber(effect.expiresAtRound),
  };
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

const fightingStyle = <Id extends string>(id: Id, name: string, summary: string, sourcePage = 88) =>
  ({ id, name, summary, automation: "automatic", source: "SRD 5.2.1", sourcePage, sourcePdfPage: sourcePage - 1 } as const);

/** The same four SRD choices power creation, advancement and equipment effects. */
export const dnd5eFightingStyles = [
  fightingStyle("archery", "Archery", "+2 to attack rolls made with Ranged weapons.", 87),
  fightingStyle("defense", "Defense", "+1 Armor Class while wearing Light, Medium, or Heavy armor."),
  fightingStyle("great-weapon-fighting", "Great Weapon Fighting", "Treat a 1 or 2 on a two-handed or versatile melee weapon damage die as a 3."),
  fightingStyle("two-weapon-fighting", "Two-Weapon Fighting", "Add the attack ability modifier to the extra attack damage granted by the Light property.")
] as const;
type FightingStyle = (typeof dnd5eFightingStyles)[number];

/** A selected style or its named feature counts once. "Fighting Style" alone grants no bonus. */
export function dnd5eHasFightingStyle(data: Record<string, unknown>, id: FightingStyle["id"]): boolean {
  const choice = recordValue(recordValue(data.levelOneChoices).fightingStyle);
  if (choice.id === id || (Array.isArray(data.feats) && data.feats.includes(`fighting-style-${id}`))) return true;
  const name = dnd5eFightingStyles.find((style) => style.id === id)?.name;
  return Boolean(name && Array.isArray(data.features) && (data.features.includes(name) || data.features.includes(`Fighting Style: ${name}`)));
}

export function dnd5eLearnedFightingStyles(data: Record<string, unknown>): string[] {
  return dnd5eFightingStyles.filter(({ id }) => dnd5eHasFightingStyle(data, id)).map(({ id }) => id);
}

/** Use class level. Champion receives another choice in addition to Fighter's first one. */
export function dnd5eFightingStyleChoices(
  className: string, classLevel: number | undefined, subclassId: string | undefined, known: readonly string[]
): FightingStyle[] | undefined {
  const earns = className === "Fighter" && (classLevel === 1 || (classLevel === 7 && subclassId?.toLowerCase() === "champion"))
    || classLevel === 2 && (className === "Paladin" || className === "Ranger");
  if (earns) return dnd5eFightingStyles.filter(({ id }) => !known.includes(id));
}

export function dnd5eDefenseStyleBonus(data: Record<string, unknown>, armor: Record<string, unknown>): number {
  return ["light", "medium", "heavy"].includes(String(armor.armorType).toLowerCase()) && dnd5eHasFightingStyle(data, "defense") ? 1 : 0;
}

/** Keep the ready weapon and suggested mastery aligned for these class kits. */
export function dndPreferredStartingWeapon(templateId: string): string | undefined {
  if (templateId === "ranger") return "longbow";
  if (templateId === "rogue") return "shortbow";
}

interface StrikeRoll {
  id: string;
  formula?: string;
  metadata?: Record<string, unknown>;
}

function weaponDice(formula: unknown) {
  if (typeof formula !== "string" || formula.length > 4096) return;
  const match = /^\+?(\d*)d(\d+)(?:\s*[+-]\s*\d+)*$/i.exec(formula.trim());
  if (!match) return;
  const count = Number(match[1] || 1);
  const sides = Number(match[2]);
  if (count > 0 && count <= 1000 && Number.isSafeInteger(sides) && sides >= 2) return { count, sides };
}

function hasDamageRider(data: Record<string, unknown>) {
  return data.save || data.rider || data.monsterRider || data.condition || data.appliesCondition ||
    data.damageTypeOptions || data.damageBreakdown || data.damageTypes || data.damageBonusFormula ||
    data.spell || data.calculationOverride || Object.keys(data).some(key => /damageFormula$/i.test(key));
}

/** Savage Attacker compares the weapon dice only. The SDK puts the type on
 * the item for plain hits and can change flat bonuses for Light or Rage. */
export function dndSavageAttackerWeapon(
  actor: Pick<Actor, "id" | "type" | "data">, roll: StrikeRoll, items: readonly Item[],
): Item | undefined {
  const feats = actor.data.feats;
  if (actor.type !== "character" || !Array.isArray(feats) ||
      !feats.some(feat => typeof feat === "string" && feat.trim().toLowerCase() === "savage attacker")) return;
  const meta = roll.metadata;
  if (meta?.effectKind !== "damage" || meta.activation !== "on-hit" || meta.sourceItemType !== "item" ||
      typeof meta.sourceItemId !== "string" || !meta.sourceItemId || hasDamageRider(meta)) return;
  const continuation = recordValue(meta.continuation);
  const versatile = continuation.role === "versatile";
  if ((!versatile && continuation.role !== "primary") || continuation.activation !== "on-hit" ||
      continuation.family !== "item:" + meta.sourceItemId ||
      roll.id !== "item-" + meta.sourceItemId + (versatile ? "-versatile-damage" : "-damage")) return;
  const weapon = items.find(item => item.id === meta.sourceItemId);
  if (!weapon || weapon.actorId !== actor.id || weapon.systemId !== DND5E_SYSTEM_ID ||
      weapon.type !== "item" || !dnd5eInventoryMetadata(weapon).quantity) return;
  const data = weapon.data;
  if (data.equipped !== true || (data.category !== "weapon" && data.equipmentCategory !== "weapon") ||
      !dndRuleDamageTypes.some(type => type === data.damageType) || hasDamageRider(data) ||
      (meta.damageType !== undefined && meta.damageType !== data.damageType)) return;
  const base = weaponDice(versatile ? data.versatileDamage : data.damage);
  const actual = weaponDice(roll.formula);
  if (!base || !actual) return;
  const martial = weaponDice(recordValue(meta.martialArts).die);
  const pool = martial && martial.sides > base.sides ? martial : base;
  if (actual.sides === pool.sides && (actual.count === pool.count ||
      (meta.criticalHit === true && actual.count === pool.count * 2))) return weapon;
}

/** A single server-derived attack and primary damage roll can be reviewed as
 * one action. More complex riders and mixed damage retain separate choices. */
export function dndStrikeDamage<T extends StrikeRoll>(
  actorId: string, attack: StrikeRoll, items: readonly Item[], rolls: readonly T[],
): { damage: T; type: string } | undefined {
  const meta = attack.metadata;
  const monster = meta?.attackType === "monster";
  const weapon = !monster && meta?.attackType === "weapon"
    ? items.find(row => row.actorId === actorId && row.type === "item" && attack.id === "item-" + row.id + "-attack")
    : undefined;
  if (!monster && weapon?.data.equipped !== true) return;
  const type = monster ? meta.damageType : weapon?.data.damageType;
  if (typeof type !== "string" || !dndRuleDamageTypes.some(name => name === type)) return;
  const prefix = attack.id.replace(/-attack$/, "");
  const damage = rolls.find(row => row.id === prefix + "-damage");
  const details = damage?.metadata;
  if (!damage || details?.damageTypeOptions || details?.damageBreakdown || details?.damageTypes) return;
  if (monster && (!/^monster-.+-attack$/.test(attack.id) || meta.action || meta.monsterRider ||
      rolls.filter(row => row.id === attack.id || row.id === damage.id).length !== 2 ||
      details?.damageType !== type || details.activation !== "on-hit" || details.save || details.condition ||
      details.recharge || details.summary || rolls.some(row => row.id === prefix + "-effect"))) return;
  return { damage, type };
}

export function dnd5eCurrencyToCopper(value: unknown): number {
  const currency = recordValue(value);
  const amount = (key: string): number => Math.max(0, Math.floor(nonNegativeNumber(currency[key]) ?? 0));
  return amount("cp") + amount("sp") * 10 + amount("ep") * 50 + amount("gp") * 100 + amount("pp") * 1000;
}

/** Catalog prices are per item or bundle, expressed to the nearest copper.
 * Apply a buyback rate only once to the extended line, so half-price stacks
 * keep their existing rounding. Compensate for decimal ties like 1.005 GP. */
export function dnd5eMerchantLinePrice(priceGp: number, units: number, rate = 1) {
  const scaled = priceGp * 100;
  const copper = Math.round(scaled + scaled * Number.EPSILON);
  const total = copper * units * rate;
  return { unitPriceGp: copper * rate / 100, totalCopper: Math.round(total) };
}

/** Compute the offer from a settled Persuasion total and this opening's private terms.
 * A tie earns the base. Without scaling, existing shops always award the base on success. */
export function dnd5eHaggleDiscount(
  shop: Pick<Dnd5eShopState, "dc" | "discountPercent" | "bonusPerPoint" | "maxDiscountPercent">,
  total: number,
): number {
  if (!shop.dc || !shop.discountPercent || !Number.isSafeInteger(total) || total < shop.dc) return 0;
  const bonus = (total - shop.dc) * (shop.bonusPerPoint ?? 0);
  return Math.min(shop.discountPercent + bonus, shop.maxDiscountPercent ?? shop.discountPercent);
}

/** Quote a unit (including a pack) once, then multiply. No split-order rounding gain. */
export function dnd5eShopPrice(entry: Dnd5eMerchantCatalogEntry, discountPercent: number): number {
  const list = dnd5eMerchantLinePrice(entry.unitPriceGp, 1).totalCopper;
  return list ? Math.max(1, Math.round(list * (100 - discountPercent) / 100)) : 0;
}

/** At a managed shop even another hero cannot sell back above the best available price. */
export function dnd5eShopBuyback(merchant: Dnd5eMerchantData, entry: Dnd5eMerchantCatalogEntry, units: number) {
  const price = dnd5eMerchantLinePrice(entry.sellPriceGp ?? entry.unitPriceGp, units,
    entry.sellPriceGp === undefined ? merchant.buybackRate : 1);
  const cap = dnd5eShopPrice(entry, merchant.shop?.maxDiscountPercent ?? merchant.shop?.discountPercent ?? 0);
  return merchant.shop && price.unitPriceGp > cap / 100 ? { unitPriceGp: cap / 100, totalCopper: cap * units } : price;
}

export function dnd5eShopListing(merchantId: string, data: Dnd5eMerchantData, item: Item) {
  const exact = item.data.merchantId === merchantId && data.catalog.find((e) => e.id === item.data.merchantCatalogEntryId);
  return exact || (item.data.compendiumId ? data.catalog.find((e) => e.compendiumEntryId === item.data.compendiumId) : undefined);
}
