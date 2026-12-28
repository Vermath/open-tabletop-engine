import { countBy } from "./collection-counts.js";
import { hasSystemRuntimeCapability, compendiumEntriesForSystem, compendiumEntryForSystem } from "./system-catalog.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { stableJson, cloneRecord } from "./stable-json.js";
import type {
  Actor,
  Item,
  CompendiumCatalogEntry,
  CompendiumConflict,
  CompendiumConflictChoice,
  CompendiumProvenance,
  CompendiumProvenanceSummary,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  DND_CUSTOM_CONTENT_KINDS,
  dndHomebrewEquipmentData,
  type GenericFantasyCompendiumEntry,
} from "@open-tabletop/system-sdk";
import { rulebookStamp } from "./rulebook-stamp.js";
import type { StateStore } from "./store.js";
import { spellCompendiumId } from "./actor-spells.js";
import { actorItems } from "./campaign-record-access.js";

export function compendiumProvenanceFromValue(
  value: unknown,
  systemId: string,
): CompendiumProvenance | undefined {
  if (!isRecord(value)) return undefined;
  const sourceKind = value.sourceKind;
  if (sourceKind !== "srd" && sourceKind !== "bundled" && sourceKind !== "user") return undefined;
  const sourceName = normalizeNonEmptyString(value.sourceName);
  const sourceVersion = normalizeNonEmptyString(value.sourceVersion);
  const contentVersion = normalizeNonEmptyString(value.contentVersion);
  const provenanceSystemId = normalizeNonEmptyString(value.systemId);
  const systemVersion = normalizeNonEmptyString(value.systemVersion);
  const rulesVersion = normalizeNonEmptyString(value.rulesVersion);
  if (
    !sourceName ||
    !sourceVersion ||
    !contentVersion ||
    provenanceSystemId !== systemId ||
    !systemVersion ||
    !rulesVersion
  )
    return undefined;
  if (!isRecord(value.license)) return undefined;
  const licenseName = normalizeNonEmptyString(value.license.name);
  const usage = value.license.usage;
  if (
    !licenseName ||
    (usage !== "srd" && usage !== "open" && usage !== "user_provided" && usage !== "private_home_game")
  )
    return undefined;
  const licenseUrl = value.license.url === undefined ? undefined : normalizeNonEmptyString(value.license.url);
  const attribution =
    value.license.attribution === undefined ? undefined : normalizeNonEmptyString(value.license.attribution);
  if (
    (value.license.url !== undefined && !licenseUrl) ||
    (value.license.attribution !== undefined && !attribution)
  )
    return undefined;
  return {
    sourceKind,
    sourceName,
    sourceVersion,
    contentVersion,
    systemId,
    systemVersion,
    rulesVersion,
    license: {
      name: licenseName,
      usage,
      ...(licenseUrl ? { url: licenseUrl } : {}),
      ...(attribution ? { attribution } : {}),
    },
  };
}

export function cloneCompendiumProvenance(provenance: CompendiumProvenance): CompendiumProvenance {
  return { ...provenance, license: { ...provenance.license } };
}

function campaignHomebrewEntry(
  item: Item,
  campaignId: string,
  systemId: string,
): CompendiumCatalogEntry | undefined {
  if (item.campaignId !== campaignId || item.systemId !== systemId || item.actorId !== undefined) return undefined;
  if (item.data.compendiumId && item.data.builderSchemaVersion === "1.0.0") return undefined;
  if (rulebookStamp(item.data)?.removed) return undefined;
  const provenance = compendiumProvenanceFromValue(item.data.compendiumProvenance, systemId);
  if (provenance?.sourceKind !== "user") return undefined;
  const data = cloneRecord(item.data);
  delete data.compendiumProvenance;
  delete data.rulebook;
  return {
    id: `campaign-item:${item.id}`,
    type: item.type,
    name: item.name,
    summary: normalizeNonEmptyString(data.summary) ?? `Campaign-owned ${item.type} with user-supplied provenance.`,
    data,
    provenance,
  };
}

export function isDndCustomContentItem(item: Item, campaignId: string): boolean {
  if (item.campaignId !== campaignId || item.systemId !== DND_5E_SRD_SYSTEM_ID || item.actorId !== undefined)
    return false;
  if (item.data.compendiumId || rulebookStamp(item.data)?.removed) return false;
  if (!DND_CUSTOM_CONTENT_KINDS.includes(item.type as (typeof DND_CUSTOM_CONTENT_KINDS)[number])) return false;
  if (item.data.customContentKind !== item.type || item.data.builderSchemaVersion !== "1.0.0") return false;
  const provenance = compendiumProvenanceFromValue(item.data.compendiumProvenance, item.systemId);
  return provenance?.sourceKind === "user";
}

export function dndCustomContentPayload(item: Item) {
  const provenance = compendiumProvenanceFromValue(item.data.compendiumProvenance, item.systemId)!;
  const book = rulebookStamp(item.data);
  const data = cloneRecord(item.data);
  delete data.compendiumProvenance;
  delete data.rulebook;
  const summary = normalizeNonEmptyString(data.summary) ?? `Campaign-owned ${item.type}.`;
  const draftData = cloneRecord(data);
  delete draftData.summary;
  delete draftData.customContentKind;
  delete draftData.builderSchemaVersion;
  delete draftData.monsterVariant;
  return {
    item: { ...item, data: cloneRecord(item.data) },
    entry: {
      id: `campaign-item:${item.id}`,
      type: item.type,
      name: item.name,
      summary,
      data,
      provenance: cloneCompendiumProvenance(provenance),
    } satisfies CompendiumCatalogEntry,
    ...(book && { book: { id: book.bookId, name: book.bookName, edited: !!book.edited } }),
    draft: {
      kind: item.type,
      name: item.name,
      summary,
      sourceName: provenance.sourceName,
      sourceVersion: provenance.sourceVersion,
      contentVersion: provenance.contentVersion,
      license: { ...provenance.license },
      data: draftData,
    },
  };
}

export function dndCustomContentAuditSummary(item: Item): Record<string, unknown> {
  const provenance = compendiumProvenanceFromValue(item.data.compendiumProvenance, item.systemId);
  return {
    kind: item.type,
    name: item.name,
    updatedAt: item.updatedAt,
    contentVersion: provenance?.contentVersion,
    sourceName: provenance?.sourceName,
    licenseUsage: provenance?.license.usage,
  };
}

function cloneCatalogEntry(entry: CompendiumCatalogEntry): CompendiumCatalogEntry {
  return { ...entry, data: cloneRecord(entry.data), provenance: cloneCompendiumProvenance(entry.provenance) };
}

export function campaignCompendiumEntries(
  store: StateStore,
  campaignId: string,
  systemId: string,
  includeCampaignHomebrew = false,
): CompendiumCatalogEntry[] {
  const entries = hasSystemRuntimeCapability(systemId, "compendium")
    ? compendiumEntriesForSystem(systemId).map(cloneCatalogEntry)
    : [];
  if (includeCampaignHomebrew) {
    for (const item of store.state.items) {
      const entry = campaignHomebrewEntry(item, campaignId, systemId);
      if (entry) entries.push(entry);
    }
  }
  return entries.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

export function filteredCampaignCompendiumEntries(
  entries: CompendiumCatalogEntry[],
  query: { q?: string; type?: string; types?: string },
) {
  const q = query.q?.trim() ?? "";
  const search = q.toLocaleLowerCase().slice(0, 160);
  const types = [...new Set(
    [query.type, query.types]
      .flatMap((value) => value?.split(",") ?? [])
      .map((value) => value.trim())
      .filter(Boolean),
  )];
  const requestedTypes = new Set(types.map((type) => type.toLocaleLowerCase()));
  const filtered = entries.filter((entry) => {
    if (requestedTypes.size > 0 && !requestedTypes.has(entry.type.toLocaleLowerCase())) return false;
    if (!search) return true;
    return `${entry.name} ${entry.summary} ${entry.type} ${entry.provenance.sourceName}`
      .toLocaleLowerCase()
      .includes(search);
  });
  return { entries: filtered, filters: { q, types } };
}

export function compendiumProvenanceSummary(
  allEntries: CompendiumCatalogEntry[],
  filteredEntries: CompendiumCatalogEntry[],
): CompendiumProvenanceSummary {
  const types = countBy(allEntries, (entry) => entry.type);
  const sources = new Map<string, CompendiumProvenanceSummary["sources"][number]>();
  for (const entry of filteredEntries) {
    const provenance = entry.provenance;
    const key = stableJson([
      provenance.sourceKind,
      provenance.sourceName,
      provenance.sourceVersion,
      provenance.contentVersion,
      provenance.license,
    ]);
    const existing = sources.get(key);
    if (existing) existing.entryCount += 1;
    else {
      sources.set(key, {
        sourceKind: provenance.sourceKind,
        sourceName: provenance.sourceName,
        sourceVersion: provenance.sourceVersion,
        contentVersion: provenance.contentVersion,
        license: { ...provenance.license },
        entryCount: 1,
      });
    }
  }
  return {
    totalEntries: allEntries.length,
    filteredEntries: filteredEntries.length,
    types: Object.fromEntries(Object.entries(types).sort(([left], [right]) => left.localeCompare(right))),
    sources: [...sources.values()].sort(
      (left, right) =>
        left.sourceName.localeCompare(right.sourceName) ||
        left.contentVersion.localeCompare(right.contentVersion),
    ),
  };
}

export function campaignCompendiumEntry(
  store: StateStore,
  campaignId: string,
  systemId: string,
  entryId: string,
  includeCampaignHomebrew = false,
): CompendiumCatalogEntry | undefined {
  // Requests for a single spell or item never need the full sorted catalog.
  if (typeof entryId !== "string") return undefined;
  if (entryId.startsWith("campaign-item:")) {
    if (!includeCampaignHomebrew) return undefined;
    const itemId = entryId.slice("campaign-item:".length);
    for (const item of store.state.items) {
      if (item.id !== itemId) continue;
      const entry = campaignHomebrewEntry(item, campaignId, systemId);
      if (entry) return entry;
    }
    return undefined;
  }
  if (!hasSystemRuntimeCapability(systemId, "compendium")) return undefined;
  const entry = compendiumEntryForSystem(systemId, entryId);
  return entry && cloneCatalogEntry(entry);
}

export function isGenericFantasyCompendiumCatalogEntry(
  entry: CompendiumCatalogEntry,
): entry is GenericFantasyCompendiumEntry {
  return entry.type === "item" || entry.type === "spell" || entry.type === "condition";
}

export function compendiumConflictChoice(value: unknown): CompendiumConflictChoice | undefined {
  return value === "keep_existing" || value === "replace_existing" || value === "merge_existing"
    ? value
    : undefined;
}

/** Attachments can replace an existing entry. Only matching purchased versions can stack. */
export function currentCompendiumEntry(
  store: StateStore,
  actor: Actor,
  entry: CompendiumCatalogEntry,
  operation: "attach" | "purchase",
): { existingItem?: Item; entryConflict?: CompendiumConflict } {
  const condition = operation === "attach" && entry.type === "condition";
  const existingItem = condition ? undefined : actorItems(store, actor).find(item =>
    entry.type === "spell" && actor.systemId === DND_5E_SRD_SYSTEM_ID
      ? item.type === "spell" && spellCompendiumId(item) === entry.id
      : item.data.compendiumId === entry.id);
  if (!existingItem && !(condition && actorHasCompendiumCondition(actor, entry.id))) return {};
  const provenance = existingItem
    ? compendiumProvenanceFromValue(existingItem.data.compendiumProvenance, existingItem.systemId)
    : actorConditionProvenance(actor, entry.id);
  const existingVersion = provenance?.contentVersion;
  const exact = existingVersion === entry.provenance.contentVersion;
  const entryConflict: CompendiumConflict = {
    kind: exact ? "exact_duplicate" : "version_conflict",
    entryId: entry.id,
    requestedVersion: entry.provenance.contentVersion,
    ...(existingVersion ? { existingVersion } : {}),
    ...(existingItem ? { existingItemId: existingItem.id } : {}),
    choices: ["keep_existing", operation === "purchase" && exact ? "merge_existing" : "replace_existing"],
  };
  return { existingItem, entryConflict };
}

function actorHasCompendiumCondition(actor: Actor, conditionId: string): boolean {
  if (!Array.isArray(actor.data.conditions)) return false;
  return actor.data.conditions.some(
    (condition) => condition === conditionId || (isRecord(condition) && condition.id === conditionId),
  );
}

function actorConditionProvenance(actor: Actor, conditionId: string): CompendiumProvenance | undefined {
  const records = isRecord(actor.data.compendiumConditionProvenance)
    ? actor.data.compendiumConditionProvenance
    : {};
  return compendiumProvenanceFromValue(records[conditionId], actor.systemId);
}

export function withActorConditionProvenance(
  data: Record<string, unknown>,
  entry: CompendiumCatalogEntry,
): Record<string, unknown> {
  const records = isRecord(data.compendiumConditionProvenance)
    ? cloneRecord(data.compendiumConditionProvenance)
    : {};
  records[entry.id] = cloneCompendiumProvenance(entry.provenance);
  return { ...data, compendiumConditionProvenance: records };
}

export function compendiumItemData(
  entry: CompendiumCatalogEntry,
  existing?: Item,
  overrides: Record<string, unknown> = {},
  actor?: Actor,
): Record<string, unknown> {
  const preservedKeys = [
    "quantity",
    "equipped",
    "attuned",
    "prepared",
    "uses",
    "charges",
    "purchasedForGp",
  ] as const;
  const preserved = existing
    ? Object.fromEntries(
        preservedKeys.flatMap((key) => (existing.data[key] === undefined ? [] : [[key, existing.data[key]]])),
      )
    : {};
  return {
    ...(entry.data.builderSchemaVersion === "1.0.0" ? dndHomebrewEquipmentData(entry, actor) : cloneRecord(entry.data)),
    ...preserved,
    ...overrides,
    compendiumId: entry.id,
    compendiumProvenance: cloneCompendiumProvenance(entry.provenance),
  };
}
