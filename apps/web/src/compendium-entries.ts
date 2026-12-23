import type { CompendiumCatalogEntry } from "@open-tabletop/core";
import { numericValue, recordValue, stringArrayValue, stringValue } from "./sheet-format.js";
import { t } from "./i18n.js";

/** What the shelf calls a group of entries. Magic items and everyday gear share
 * an entry type, but nobody shops for them in the same place. */
export type CompendiumShelf = string;
export type StatBlocks = ReadonlyMap<string, Record<string, unknown>>;
export interface CompendiumFacet { key: string; label: string; all: string; options: { value: string; label: string }[] }

const shelfOrder = ["monster", "spell", "magic", "item", "condition"];

export function compendiumShelf(entry: CompendiumCatalogEntry): CompendiumShelf {
  return entry.type === "item" && entry.data.magicItem === true && entry.data.category === "magic-item" ? "magic" : entry.type;
}

export function compendiumShelfLabel(shelf: CompendiumShelf): string {
  const names: Record<string, string> = {
    monster: t("Monsters"), spell: t("Spells"), magic: t("Magic items"), item: t("Gear"), condition: t("Conditions"),
    class: t("Classes"), subclass: t("Subclasses"), species: t("Species"), background: t("Backgrounds"), feat: t("Feats"),
  };
  return names[shelf] ?? words(shelf);
}

export function compendiumShelves(entries: readonly CompendiumCatalogEntry[]): { shelf: CompendiumShelf; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(compendiumShelf(entry), (counts.get(compendiumShelf(entry)) ?? 0) + 1);
  const place = (shelf: string) => { const index = shelfOrder.indexOf(shelf); return index < 0 ? shelfOrder.length : index; };
  return [...counts].map(([shelf, count]) => ({ shelf, count }))
    .sort((left, right) => place(left.shelf) - place(right.shelf) || left.shelf.localeCompare(right.shelf));
}

/** "very rare" → "Very rare", "dexCap" → "Dex cap". */
export function words(value: string): string {
  const spaced = value.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function challengeValue(challenge: unknown): number {
  const text = String(challenge ?? "");
  const [top, bottom] = text.split("/").map(Number);
  return bottom ? top! / bottom : Number.isFinite(top) && text ? top! : -1;
}

const creatureKind = (block: Record<string, unknown> | undefined) =>
  stringValue(block?.creatureType)?.replace(/\s*\(.*$/, "").replace(/^Swarm of .*$/, "Swarm");

export function entryStatBlock(entry: CompendiumCatalogEntry, blocks: StatBlocks): Record<string, unknown> | undefined {
  if (entry.type !== "monster") return;
  const own = recordValue(entry.data.statBlock);
  return blocks.get(entry.id) ?? (Object.keys(own).length ? own : entry.data.abilities ? entry.data : undefined);
}

export function spellLevelLabel(level: number): string {
  return level === 0 ? t("Cantrip") : t("Level {0}", String(level));
}

/** The one line under a name that tells two results apart. */
export function compendiumEntryLine(entry: CompendiumCatalogEntry, blocks: StatBlocks): string {
  const { data } = entry;
  if (entry.type === "monster") {
    const block = entryStatBlock(entry, blocks);
    const challenge = data.challengeRating ?? block?.challengeRating;
    return [challenge !== undefined && t("CR {0}", String(challenge)), [stringValue(block?.size), stringValue(block?.creatureType)?.toLowerCase()].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  }
  if (entry.type === "spell") {
    return [data.level !== undefined && spellLevelLabel(numericValue(data.level, 0)), stringValue(data.school),
      data.concentration === true && t("concentration"), data.ritual === true && t("ritual")].filter(Boolean).join(" · ");
  }
  if (entry.type === "item") {
    const magic = compendiumShelf(entry) === "magic";
    const kind = stringValue(magic ? data.magicItemCategory : data.equipmentCategory ?? data.category);
    return [kind && words(kind), magic ? stringValue(data.rarity) : itemFigure(data),
      typeof data.costGp === "number" && !magic && t("{0} gp", formatAmount(data.costGp))].filter(Boolean).join(" · ");
  }
  return compendiumSummary(entry) ?? "";
}

function itemFigure(data: Record<string, unknown>): string | undefined {
  if (stringValue(data.damage)) return [stringValue(data.damage), stringValue(data.damageType)].filter(Boolean).join(" ");
  return typeof data.armorBase === "number" ? t("AC {0}", String(data.armorBase)) : undefined;
}

/** Hundreds of catalog items only say that they are catalog items. Leave that
 * out: their facts say more. */
export function compendiumSummary(entry: CompendiumCatalogEntry): string | undefined {
  const summary = entry.summary.trim().replace(/ metadata\b/g, "");
  return /^SRD (magic item|adventuring gear|tool) ?(entry )?(with|for)\b/.test(summary) ? undefined : summary || undefined;
}

const facets: Record<string, { key: string; read(entry: CompendiumCatalogEntry, blocks: StatBlocks): string[] }[]> = {
  monster: [
    { key: "challenge", read: (entry, blocks) => { const value = entry.data.challengeRating ?? entryStatBlock(entry, blocks)?.challengeRating; return value === undefined ? [] : [String(value)]; } },
    { key: "creature", read: (entry, blocks) => { const kind = creatureKind(entryStatBlock(entry, blocks)); return kind ? [kind] : []; } },
  ],
  spell: [
    { key: "level", read: ({ data }) => data.level === undefined ? [] : [String(data.level)] },
    { key: "school", read: ({ data }) => [stringValue(data.school) ?? ""].filter(Boolean) },
    { key: "class", read: ({ data }) => stringArrayValue(data.classes) ?? [] },
  ],
  magic: [
    { key: "rarity", read: ({ data }) => [stringValue(data.rarity) ?? ""].filter(Boolean) },
    { key: "kind", read: ({ data }) => [stringValue(data.magicItemCategory) ?? ""].filter(Boolean) },
  ],
  item: [{ key: "kind", read: ({ data }) => [stringValue(data.equipmentCategory) ?? stringValue(data.category) ?? ""].filter(Boolean) }],
};
const rarities = ["common", "uncommon", "rare", "very rare", "legendary", "artifact"];

export function compendiumFacets(shelf: CompendiumShelf, entries: readonly CompendiumCatalogEntry[], blocks: StatBlocks): CompendiumFacet[] {
  const names: Record<string, [string, string]> = {
    challenge: [t("Challenge"), t("Any challenge")], creature: [t("Creature type"), t("Any type")],
    level: [t("Spell level"), t("Any level")], school: [t("School"), t("Any school")], class: [t("Class"), t("Any class")],
    rarity: [t("Rarity"), t("Any rarity")], kind: [t("Kind"), t("Any kind")],
  };
  return (facets[shelf] ?? []).flatMap(({ key, read }) => {
    const values = [...new Set(entries.flatMap((entry) => compendiumShelf(entry) === shelf ? read(entry, blocks) : []))];
    if (values.length < 2) return [];
    values.sort((left, right) => key === "challenge" || key === "level" ? challengeValue(left) - challengeValue(right)
      : key === "rarity" ? rarities.indexOf(left) - rarities.indexOf(right) : left.localeCompare(right));
    return [{ key, label: names[key]![0], all: names[key]![1], options: values.map((value) => ({
      value, label: key === "challenge" ? t("CR {0}", value) : key === "level" ? spellLevelLabel(Number(value)) : words(value),
    })) }];
  });
}

/** Names that match come before entries that only mention the words. */
export function findCompendiumEntries(entries: readonly CompendiumCatalogEntry[], query: {
  search: string; shelf: CompendiumShelf; chosen: Readonly<Record<string, string>>; byRank?: boolean;
}, blocks: StatBlocks): CompendiumCatalogEntry[] {
  const search = query.search.trim().toLocaleLowerCase();
  const rules = (facets[query.shelf] ?? []).filter(({ key }) => query.chosen[key]);
  const found: { entry: CompendiumCatalogEntry; rank: number }[] = [];
  for (const entry of entries) {
    if (query.shelf && compendiumShelf(entry) !== query.shelf) continue;
    if (rules.some(({ key, read }) => !read(entry, blocks).includes(query.chosen[key]!))) continue;
    const name = entry.name.toLocaleLowerCase();
    const rank = !search ? 0 : name === search ? 0 : name.startsWith(search) ? 1 : name.includes(search) ? 2
      : [entry.type, compendiumSummary(entry) ?? "", entry.provenance.sourceName, compendiumEntryLine(entry, blocks)].join(" ").toLocaleLowerCase().includes(search) ? 3 : -1;
    if (rank >= 0) found.push({ entry, rank });
  }
  const step = (entry: CompendiumCatalogEntry) => !query.byRank ? 0
    : entry.type === "monster" ? challengeValue(entry.data.challengeRating) : numericValue(entry.data.level, 0);
  return found.sort((left, right) => left.rank - right.rank || step(left.entry) - step(right.entry) || left.entry.name.localeCompare(right.entry.name)).map(({ entry }) => entry);
}

export function formatAmount(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

const units: [RegExp, string][] = [
  [/CubicFt$/, " cubic ft"], [/Ft$/, " ft"], [/Lb$/, " lb"], [/Gp$/, " gp"], [/Miles$/, " miles"], [/Minutes$/, " minutes"], [/Hours$/, " hours"],
  [/Days$/, " days"], [/Inches$/, " in"], [/Percent$/, "%"], [/Gallons$/, " gallons"], [/Pints$/, " pints"], [/Pages$/, " pages"],
];

function factValue(value: unknown, unit = ""): string | undefined {
  if (typeof value === "number") return formatAmount(value) + unit;
  if (typeof value === "string") return value.replace(/@attributes\.(\w+)/g, "$1").trim() || undefined;
  if (Array.isArray(value)) {
    const list = value.map((item) => typeof item === "object" ? undefined : factValue(item, unit));
    return list.length && list.every(Boolean) ? list.join(", ") : undefined;
  }
  if (!value || typeof value !== "object") return;
  const parts = Object.entries(value).map(([key, part]) => fact(key, part));
  return parts.length && parts.length <= 5 && parts.every(Boolean) ? parts.map((part) => [part!.label.toLowerCase(), part!.value].filter(Boolean).join(" ")).join(", ") : undefined;
}

function fact(key: string, value: unknown): { label: string; value?: string } | undefined {
  if (value === false || value === undefined || value === null) return;
  const [pattern, unit] = units.find(([ending]) => ending.test(key)) ?? [];
  const label = words(key.replace(pattern ?? "", "").replace(/Formula$/, "") || key);
  if (value === true) return { label };
  const text = factValue(value, unit);
  return text ? { label, value: text } : undefined;
}

// Shown in the card's own rows, or only of use to the rules engine.
const placed = new Set(["source", "tags", "category", "equipmentCategory", "magicItem", "magicItemCategory", "rarity", "requiresAttunement", "attunementRequirement",
  "costGp", "weightLb", "damage", "versatileDamage", "damageType", "ability", "equipped", "weaponCategory", "weaponKind", "properties", "mastery", "armorType", "armorKind",
  "armorBase", "dexBonus", "dexCap", "strengthRequirement", "stealthDisadvantage", "variantOf", "toolId", "toolGroup", "craftingDays", "craftingCostGp", "identifyRevealsAs",
  "sourceHeadingAlias", "alsoWeaponId", "initialSpellSelection", "componentStorage", "builderSchemaVersion", "customContentKind", "stackable"]);

/** Everything else the rules know about an item or condition, in plain words. */
export function compendiumFacts(entry: CompendiumCatalogEntry): { label: string; value?: string }[] {
  if (entry.data.builderSchemaVersion) return [];
  const { data } = entry;
  return Object.entries(data).flatMap(([key, value]) => {
    const dice = /^(.*)Type$/.exec(key)?.[1];
    if (placed.has(key) || (dice && stringValue(data[`${dice}Formula`]))) return [];
    const kind = /Formula$/.test(key) && stringValue(data[key.replace(/Formula$/, "Type")]);
    const found = fact(key, value);
    return found ? [kind ? { ...found, value: `${found.value} ${kind}` } : found] : [];
  });
}

/** The full text of an entry someone at the table wrote. Bundled entries say
 * the same things through their summary, rows and facts. */
export function campaignEntryText(entry: CompendiumCatalogEntry): { paragraphs: string[]; features: Record<string, unknown>[] } {
  const { data } = entry;
  if (!data.builderSchemaVersion) return { paragraphs: [], features: [] };
  const description = stringValue(data.description);
  const named = entry.type === "monster" ? [] : [data.traits, data.features, data.benefits, data.effects].flatMap((list) => Array.isArray(list) ? list : []);
  const features = named.map((row) => typeof row === "string" ? { name: row } : recordValue(row)).filter((row) => stringValue(row.name))
    .map((row) => typeof row.level === "number" ? { ...row, name: t("Level {0}", String(row.level)) + ": " + String(row.name) } : row);
  const extra = (label: string, value: unknown) => {
    const text = Array.isArray(value) ? stringArrayValue(value)?.join(", ") : stringValue(value);
    return text ? [label + ": " + text] : [];
  };
  return {
    paragraphs: [
      ...(description && description !== entry.summary ? [description] : []),
      ...extra(t("At higher levels"), data.higherLevels),
      ...extra(t("Prerequisites"), data.prerequisites),
      ...extra(t("Decided at the table"), data.manualAdjudication),
    ],
    features,
  };
}
