import { assertSceneVisionBudgetForChanges } from "./scene-vision-budget.js";
import {
  canonicalSceneLight, checkFoundryDraft, createId, createTimestamped, existingFoundryNames, foundryAbilities, foundryAdapterId,
  foundryLimits, foundryNameKey, type Actor, type Campaign, type ContentImportAppliedRecord, type ContentImportEntity,
  type ContentImportSource, type EngineState, type FoundryActor, type FoundryDraft, type FoundryItem, type Item,
  type JournalEntry, type PermissionName, type RollableTable, type Scene, type Token
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION, dnd5eSrdCompendium,
  validateDnd5eSrdActor, validateDnd5eSrdItem, type GenericFantasyCompendiumEntry
} from "@open-tabletop/system-sdk";
import { appliedContentImportRecord, contentImportRecordId } from "./archive-operations.js";
import { isAssetDeliverable } from "./asset-operations.js";
import { hasDoorAccess } from "./door-offers.js";
import { validForegroundCollection } from "./scene-foreground.js";

export function foundryPermissions(entities: ContentImportEntity[]): Set<PermissionName> {
  const required = new Set<PermissionName>();
  for (const { kind, data } of entities) {
    if (kind === "scene") {
      required.add("scene.create");
      if (hasDoorAccess(data)) {
        required.add("scene.update");
        required.add("token.reveal");
      }
      if (Array.isArray(data.tokens) && data.tokens.length) required.add("token.create");
    }
    if (kind === "actor") {
      required.add("actor.create");
      if (Array.isArray(data.items) && data.items.length) required.add("actor.update");
    }
    if (kind === "item") required.add("actor.update");
    if (kind === "journal") required.add("journal.create");
  }
  return required;
}

export function foundryRollbackPermissions(records: ContentImportAppliedRecord[]): Set<PermissionName> {
  const required = new Set<PermissionName>();
  for (const { collection } of records) {
    if (collection === "actors") required.add("actor.delete");
    if (collection === "items") required.add("actor.update");
    if (collection === "scenes") required.add("scene.delete");
    if (collection === "tokens") required.add("token.delete");
    if (collection === "journals") required.add("journal.delete");
  }
  return required;
}

const srdName = (name: string) => name.trim().toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
let srdByName: Map<string, GenericFantasyCompendiumEntry[]> | undefined;

// Only installed rules can supply automation. A matching spell and piece of
// equipment may have the same name, e.g. Shield. Ambiguous matches stay custom.
function matchSrd(item: FoundryItem) {
  if (!srdByName) {
    srdByName = new Map();
    for (const entry of dnd5eSrdCompendium()) {
      const key = srdName(entry.name);
      srdByName.set(key, [...(srdByName.get(key) ?? []), entry]);
    }
  }
  const matches = srdByName.get(srdName(item.name))?.filter((entry) => {
    if (item.type === "spell") return entry.type === "spell" && (item.level === undefined || item.level === entry.data.level);
    if (entry.type !== "item") return false;
    if (item.type === "weapon") return entry.data.equipmentCategory === "weapon";
    return ["equipment", "tool", "consumable", "loot", "container"].includes(item.type) && entry.data.equipmentCategory !== "weapon";
  });
  return matches?.length === 1 ? matches[0] : undefined;
}

function actorFields(input: FoundryActor, dnd: boolean) {
  const { type, sourceId: _source, items: _items, imageAssetId, ...fields } = input;
  const level = fields.level ?? 1;
  const character = type === "character" ? {
    class: "Adventurer", level,
    hitDice: { current: level, max: level, size: "d8" },
    proficiencyBonus: 2 + Math.floor((level - 1) / 4),
  } : {};
  const defaults = Object.fromEntries(Object.values(foundryAbilities).map((key) => [key, 10]));
  return {
    type, imageAssetId,
    data: {
      ...(dnd ? { ruleset: DND_5E_SRD_VERSION } : {}),
      ...character, ...fields, attributes: { ...defaults, ...fields.attributes }, conditions: [],
      foundrySource: { adapterId: foundryAdapterId, type }
    }
  };
}

function itemFields(input: FoundryItem, dnd: boolean) {
  const match = dnd && input.matchSrd !== false ? matchSrd(input) : undefined;
  const { name, type, weight, priceGp, description, matchSrd: _match, ...fields } = input;
  return {
    name,
    type: match?.type ?? type,
    data: {
      ...(match ? { ...structuredClone(match.data), compendiumId: match.id } : {}),
      ...fields,
      ...(weight !== undefined ? { weightLb: weight } : {}),
      ...(priceGp !== undefined ? { costGp: priceGp } : {}),
      ...(description ? { notes: description } : {}),
      foundrySource: { adapterId: foundryAdapterId, type, ...(match ? { srdId: match.id } : {}) }
    }
  };
}

function assertPortable(record: Actor | Item) {
  if (record.systemId !== DND_5E_SRD_SYSTEM_ID) return;
  const report = "permissions" in record ? validateDnd5eSrdActor(record) : validateDnd5eSrdItem(record);
  const issue = report.issues.find((entry) => entry.severity === "error");
  if (issue) throw new Error(record.name + " needs review at " + issue.path + ". " + issue.message);
}

type Imported = Pick<EngineState, "actors" | "items" | "journals" | "scenes" | "tokens" | "rollableTables">;

/** Both preview and apply stage a complete batch against the current campaign.
 * Only the apply route invokes commit, after every selected document passes.
 */
export function prepareFoundryWorld(
  state: EngineState, campaign: Campaign, userId: string, source: ContentImportSource, entities: ContentImportEntity[]
) {
  if (source.sourceType !== "adapter" || source.adapterId !== foundryAdapterId || source.license.usage !== "private_home_game" ||
    source.sourceUrl || !source.sourceName.trim() || source.sourceName.length > 160) {
    throw new Error("Choose a local, private Foundry export.");
  }
  if (!entities.length || entities.length > foundryLimits.selected ||
    Buffer.byteLength(JSON.stringify(entities.map(({ kind, name, data }) => ({ kind, name, data })))) > foundryLimits.batchBytes) {
    throw new Error("Choose up to 250 documents and keep the converted batch under 900 KiB.");
  }
  const names = existingFoundryNames(state, campaign.id);
  const actorIds = new Map<string, string>();
  const staged: Imported = { actors: [], items: [], journals: [], scenes: [], tokens: [], rollableTables: [] };
  const records: ContentImportAppliedRecord[] = [];
  const warnings = new Map<string, string[]>();
  const systemId = campaign.defaultSystemId;
  const dnd = systemId === DND_5E_SRD_SYSTEM_ID;
  const campaignId = campaign.id;
  const assets = new Set(state.assets.filter((asset) => asset.campaignId === campaignId && asset.storage &&
    asset.mimeType.startsWith("image/") && asset.security?.status === "clean" && asset.lifecycle?.status !== "archived" &&
    isAssetDeliverable(asset)).map((asset) => asset.id));
  const checkAsset = (id: string | undefined) => {
    if (id && !assets.has(id)) throw new Error("A linked image is unavailable in this campaign. Choose an active uploaded image or omit it.");
  };
  const used = new Set<string>();
  function add<C extends keyof Imported>(collection: C, entityId: string, record: Imported[C][number]) {
    if (used.has(record.id) || state[collection].some((item) => item.id === record.id)) throw new Error("An imported record already exists.");
    used.add(record.id);
    const target: Array<{ id: string }> = staged[collection];
    target.push(record);
    records.push(appliedContentImportRecord(collection, entityId, record));
  }

  let children = 0;
  const documents = entities.map((entity) => {
    if (entity.provenance?.adapterId !== foundryAdapterId) throw new Error("Inconsistent import provenance.");
    checkFoundryDraft(entity);
    const draft: FoundryDraft = entity;
    const key = foundryNameKey(draft.kind, draft.name);
    if (names.has(key)) throw new Error(`“${draft.name}” already exists. Rename or exclude the duplicate before applying.`);
    names.add(key);
    if ((draft.kind === "actor" || draft.kind === "item") && !dnd && systemId !== "generic-fantasy") {
      throw new Error("Select a D&D SRD or Generic Fantasy campaign for actors and items, or exclude those records.");
    }
    const id = contentImportRecordId(campaignId, entity);
    if (draft.kind === "actor") {
      children += draft.data.items.length;
      if (draft.data.sourceId) {
        if (actorIds.has(draft.data.sourceId)) throw new Error("Two actors share a source ID. Choose one to link scene tokens.");
        actorIds.set(draft.data.sourceId, id);
      }
    }
    if (draft.kind === "scene") children += draft.data.tokens.length;
    return { id, entityId: entity.id, draft };
  });
  if (children > foundryLimits.totalChildren) throw new Error("Split the import into batches of up to 1,000 embedded items and tokens.");
  let sortOrder = state.scenes.reduce((max, scene) => scene.campaignId === campaignId ? Math.max(max, scene.sortOrder) : max, 0);

  for (const { id, entityId, draft } of documents) {
    const { name } = draft;
    const notes: string[] = [];
    warnings.set(entityId, notes);
    const matched: string[] = [];
    function addItem(input: FoundryItem, itemId: string, actorId?: string) {
      const fields = itemFields(input, dnd);
      if (fields.data.foundrySource.srdId) matched.push(fields.name);
      const item: Item = createTimestamped("item", { ...fields, id: itemId, actorId, systemId, campaignId });
      assertPortable(item);
      add("items", entityId, item);
    }
    if (draft.kind === "actor") {
      checkAsset(draft.data.imageAssetId);
      const actor: Actor = createTimestamped("act", {
        ...actorFields(draft.data, dnd), name, id, campaignId, systemId,
        permissions: { [userId]: ["actor.read", "actor.readPrivate", "actor.update"] }
      });
      assertPortable(actor);
      add("actors", entityId, actor);
      draft.data.items.forEach((item) => addItem(item, createId("item_imp"), actor.id));
    } else if (draft.kind === "item") {
      addItem({ ...draft.data, name }, id);
    } else if (draft.kind === "journal") {
      add("journals", entityId, createTimestamped("jnl", {
        id, campaignId, title: name, body: draft.data.body, kind: "entry", visibility: "gm_only",
        visibleToActorIds: [], visibleToUserIds: [], tags: ["content-import", "foundry"], canonStatus: "draft",
        links: [], revisions: [], revision: 1, createdBy: userId, updatedBy: userId
      } satisfies Omit<JournalEntry, "createdAt" | "updatedAt">));
    } else if (draft.kind === "rollable_table") {
      const table: RollableTable = createTimestamped("tbl", { id, name, campaignId, ...draft.data, visibility: "gm_only" as const });
      add("rollableTables", entityId, table);
    } else {
      const { tiles, tokens, walls, lights, showGrid, ...settings } = draft.data;
      checkAsset(settings.backgroundAssetId);
      const scene: Scene = createTimestamped("scn", {
        ...settings, id, name, campaignId, active: false, sortOrder: ++sortOrder, fog: [], annotations: [],
        metadata: { gridOverlayVisible: showGrid, importedByAdapter: foundryAdapterId },
        walls: walls.map((wall) => ({ ...wall, id: createId("wall") })),
        lights: lights.map((light) => canonicalSceneLight({ ...light, id: createId("light") })),
        foregroundTiles: tiles.map(({ hidden, ...tile }) => {
          checkAsset(tile.imageAssetId);
          return { ...tile, id: createId("tile"), kind: "image" as const, audience: hidden ? "gm" as const : "players" as const };
        }),
      });
      if (!validForegroundCollection(scene.foregroundTiles, scene.width, scene.height)) throw new Error("Check scene tile positions and dimensions.");
      add("scenes", entityId, scene);
      let unlinked = 0;
      for (const { actorSourceId, ...piece } of tokens) {
        checkAsset(piece.imageAssetId);
        const actorId = actorSourceId && actorIds.get(actorSourceId);
        if (actorSourceId && !actorId) unlinked++;
        const token: Token = createTimestamped("tok", { ...piece, sceneId: scene.id, actorId, metadata: {}, ownerUserIds: [] });
        add("tokens", entityId, token);
      }
      if (unlinked) notes.push(`${unlinked} ${unlinked === 1 ? "token has" : "tokens have"} no source actor in this selection and will be unlinked.`);
    }
    if (matched.length) notes.push(`Installed SRD rules for ${matched.slice(0, 10).join(", ")}${matched.length > 10 ? " and " + (matched.length - 10) + " others" : ""}.`);
  }

  assertSceneVisionBudgetForChanges(state, staged.scenes, staged.tokens);
  return {
    warnings,
    commit() {
      state.actors.push(...staged.actors);
      state.items.push(...staged.items);
      state.journals.push(...staged.journals);
      state.scenes.push(...staged.scenes);
      state.tokens.push(...staged.tokens);
      state.rollableTables.push(...staged.rollableTables);
      return records;
    }
  };
}
