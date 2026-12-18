import type { LibraryCampaign, LibraryCatalog, LibraryCopyKind, LibraryDependency, LibraryItem, LibraryReference } from "@open-tabletop/api-contracts";
import {
  exceedsSceneVisionBudget, type Campaign, type Handout, type JournalEntry, type MapAsset,
  type PermissionName, type RollableTable, type Scene, type StoredCardDeck,
} from "@open-tabletop/core";
import { isAssetDeliverable } from "./asset-operations.js";
import { canCampaign, canReadHandout, canReadJournalEntry, canReadSceneRecord } from "./campaign-record-access.js";
import { cardFaces } from "./card-deck.js";
import { readCardDeckInput } from "./card-deck-validation.js";
import { encounterLibrary, type CopyableEncounter } from "./library-copy-encounters.js";
import { validatedTable } from "./rollable-tables.js";
import type { StateStore } from "./store.js";

export class LibraryCopyError extends Error {
  constructor(readonly status: 400 | 403 | 409 | 413, message: string) { super(message); }
  get code() { return this.status === 403 ? "forbidden" : this.status === 409 ? "conflict" : "invalid_library_copy"; }
}

export type CopySource =
  | { kind: "scene"; row: Scene }
  | { kind: "journal"; row: JournalEntry }
  | { kind: "encounter"; row: CopyableEncounter }
  | { kind: "handout"; row: Handout }
  | { kind: "deck"; row: StoredCardDeck }
  | { kind: "table"; row: RollableTable }
  | { kind: "image"; row: MapAsset };

export const libraryKey = ({ kind, id }: LibraryReference) => kind + ":" + id;
const describe = ({ id, name, updatedAt }: Campaign): LibraryCampaign => ({ id, name, updatedAt });
const counted = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const sourceGrants: PermissionName[] = [
  "campaign.read", "campaign.update", "scene.read", "journal.read", "journal.readSecret", "handout.read", "handout.readSecret",
];
const destinationGrants: PermissionName[] = [...sourceGrants, "scene.create", "journal.create", "handout.create"];

/** A delegated edit, player role with additional grants, or organization
 * privilege alone never opens a second campaign's library. */
export function eligibleLibraries(store: StateStore, userId: string, destinationId: string, sourceId?: string) {
  const seats = new Set(store.state.members.filter((member) =>
    member.userId === userId && (member.role === "owner" || member.role === "gm")).map((member) => member.campaignId));
  const manages = (row: Campaign, permissions: PermissionName[]) => !row.archivedAt && seats.has(row.id) &&
    permissions.every((permission) => canCampaign(store, userId, row.id, permission));
  const denied = new LibraryCopyError(403, "Choose two active campaigns you manage as owner or GM in this workspace.");
  const destination = store.state.campaigns.find((row) => row.id === destinationId);
  if (!destination || !manages(destination, destinationGrants)) throw denied;
  const sources = store.state.campaigns.filter((row) =>
    row.id !== destinationId && row.organizationId === destination.organizationId && manages(row, sourceGrants));
  const source = sources.find((row) => row.id === sourceId);
  if (sourceId !== undefined && !source) throw denied;
  return { destination, sources, source };
}

function readyImage(asset: MapAsset, limit: number) {
  return asset.storage && asset.checksum && asset.image && !asset.image.animated && asset.sizeBytes > 0 &&
    asset.sizeBytes <= limit && asset.image.width * asset.image.height <= 40_000_000 &&
    ["image/png", "image/jpeg", "image/webp"].includes(asset.mimeType) &&
    asset.security?.status === "clean" && asset.lifecycle?.status !== "archived" && isAssetDeliverable(asset);
}

export interface LibraryContext {
  catalog: LibraryCatalog;
  userId: string;
  source?: LibraryCampaign;
  records: Map<string, CopySource>;
}

export function libraryCatalog(
  store: StateStore, userId: string, libraries: ReturnType<typeof eligibleLibraries>, maxAssetBytes: number,
): LibraryContext {
  const { source, destination, sources } = libraries;
  const catalog: LibraryCatalog = { destination: describe(destination), sources: sources.map(describe), items: [], unavailable: 0 };
  const records = new Map<string, CopySource>();
  if (!source) return { catalog, records, userId };

  const state = store.state;
  function add(record: CopySource, name: string, summary: string, dependencies: LibraryDependency[] = [], omissions: string[] = []) {
    const item: LibraryItem = {
      id: record.row.id, kind: record.kind, updatedAt: record.row.updatedAt, name, summary, dependencies, omissions,
      ...(record.kind === "image" ? { image: { mimeType: record.row.mimeType, sizeBytes: record.row.sizeBytes } } : {}),
    };
    records.set(libraryKey(item), record);
    catalog.items.push(item);
  }
  const tokenCounts = new Map<string, number>();
  for (const token of state.tokens) tokenCounts.set(token.sceneId, (tokenCounts.get(token.sceneId) ?? 0) + 1);
  for (const row of state.scenes) {
    if (row.campaignId !== source.id || !canReadSceneRecord(store, userId, row)) continue;
    if (exceedsSceneVisionBudget(row.walls, row.lights, [], row.id)) { catalog.unavailable++; continue; }
    const omissions = [];
    if (tokenCounts.has(row.id)) omissions.push(`Tokens omitted (${tokenCounts.get(row.id)})`);
    if (row.foregroundTiles?.length) omissions.push("Overhead layer omitted");
    if (row.levels?.links.length) omissions.push("Floor passages omitted");
    if (row.difficultTerrain?.length || row.annotations.length) omissions.push("Terrain and annotations omitted");
    const dependencies: LibraryDependency[] = (row.mapPins ?? []).map((pin) => ({ kind: pin.targetType, id: pin.targetId, relation: "pin" }));
    if (row.backgroundAssetId) dependencies.unshift({ kind: "image", id: row.backgroundAssetId, relation: "background" });
    add({ kind: "scene", row }, row.name, `${row.width} × ${row.height} · ${counted(row.walls.length, "wall")} · ${counted(row.lights.length, "light")}`, dependencies, omissions);
  }
  const maps = new Set(catalog.items.map((item) => item.id));
  const unavailableEncounters = encounterLibrary(store, userId, source, destination, maps, (row, summary, dependencies) =>
    add({ kind: "encounter", row }, row.name, summary, dependencies));
  if (unavailableEncounters) {
    catalog.unavailable += unavailableEncounters;
    catalog.unavailableEncounters = unavailableEncounters;
  }
  for (const row of state.journals) {
    if (row.campaignId !== source.id || !canReadJournalEntry(store, userId, row)) continue;
    const dependencies: LibraryDependency[] = [];
    if (row.parentId) dependencies.push({ kind: "journal", id: row.parentId, relation: "folder" });
    const links = row.links ?? [];
    for (const link of links) {
      if (supportsLink(link.targetType)) {
        dependencies.push({ kind: link.targetType, id: link.targetId, relation: "journal link" });
      }
    }
    const omissions = links.length > dependencies.filter((item) => item.relation === "journal link").length ? ["Character or item links omitted"] : [];
    add({ kind: "journal", row }, row.title, row.kind === "folder" ? "Folder only" : counted(row.body.length, "character"), dependencies, omissions);
  }
  for (const row of state.handouts) {
    if (row.campaignId !== source.id || !canReadHandout(store, userId, row)) continue;
    add({ kind: "handout", row }, row.title, `${counted(row.body.length, "character")} · ${counted(row.assetIds.length, "attachment")}`,
      row.assetIds.map((id) => ({ kind: "image", id, relation: "attachment" })));
  }
  for (const row of state.rollableTables) {
    if (row.campaignId !== source.id) continue;
    if (!validatedTable(row)) { catalog.unavailable++; continue; }
    const journals = new Set<string>();
    let unsupported = false;
    for (const { link } of row.entries) {
      if (link?.kind === "journal") journals.add(link.id);
      else if (link) unsupported = true;
    }
    add({ kind: "table", row }, row.name, `${counted(row.entries.length, "weighted result")} · ${row.category}`,
      [...journals].map((id) => ({ kind: "journal", id, relation: "journal link" })),
      unsupported ? ["Character or item links omitted"] : []);
  }
  for (const row of state.cardDecks) {
    if (row.campaignId !== source.id) continue;
    if (!readCardDeckInput(row.input)) { catalog.unavailable++; continue; }
    add({ kind: "deck", row }, row.input.name, `${counted(cardFaces(row.input.contents).length, "card")} · ${row.input.contents.kind}`);
  }
  for (const row of state.assets) {
    if (row.campaignId !== source.id) continue;
    if (!readyImage(row, maxAssetBytes)) { catalog.unavailable++; continue; }
    add({ kind: "image", row }, row.name, `${row.image!.width} × ${row.image!.height} · ${row.mimeType.slice(6).toUpperCase()}`);
  }
  // Never disclose IDs or names of missing, unavailable or out-of-campaign targets.
  for (const item of catalog.items) {
    const visible = item.dependencies.filter((target) => records.has(libraryKey(target)));
    if (visible.length !== item.dependencies.length) item.omissions.push("Some linked records are unavailable");
    item.dependencies = visible;
  }
  return { catalog, records, userId, source: describe(source) };
}

export function supportsLink(kind: string): kind is Extract<LibraryCopyKind, "scene" | "journal" | "handout" | "encounter"> {
  return kind === "scene" || kind === "journal" || kind === "handout" || kind === "encounter";
}
