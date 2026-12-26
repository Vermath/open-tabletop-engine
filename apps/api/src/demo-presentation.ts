import { readFile } from "node:fs/promises";
import { appendSceneActivationHistory, createId, createTimestamped, emptyState, emberVaultGeometry, emberVaultId, emberVaultLayout, normalizeHandout, nowIso, type Actor, type Campaign, type Encounter, type Handout, type Item, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import { dnd5eSrdCharacterTemplate, dnd5eSrdMonsterActorData, type CharacterTemplate } from "@open-tabletop/system-sdk";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import type { AssetStorage } from "./asset-storage.js";
import { createTemplateItems } from "./character-portability.js";
import { migrateDnd5eSrdStoredArmorClassIntent } from "./dnd-armor-class-intent.js";
import { MemoryStateStore, type StateStore } from "./store.js";

type IngestDemoAsset = (campaignId: string, name: string, bytes: Buffer) => Promise<MapAsset>;

/** Originals and renditions may have been written even if the provider throws. */
export function stageVaultAssets(storage: Pick<AssetStorage, "put" | "delete">) {
  const attempted: MapAsset[] = [];
  const writer: Pick<AssetStorage, "put"> = {
    put: async (asset, bytes) => {
      attempted.push(asset);
      asset.storage = await storage.put(asset, bytes);
      return asset.storage;
    },
  };
  const transaction: ArchiveAssetRestoreTransaction = {
    get restoredFiles() { return attempted.length; },
    commit: async () => {},
    rollback: async () => {
      const results = await Promise.allSettled(attempted.map((asset) => storage.delete(asset)));
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length) throw new AggregateError(failures.map((failure) => failure.reason), "Failed to remove staged Ember Vault assets");
    },
  };
  return { writer, transaction };
}

const { width, height, gridSize, visionRadius, heroes: [valenStart, miraStart] } = emberVaultLayout;
const threats = { sentry: "animated-armor", scout: "goblin-warrior", elemental: "magma-mephit" };
const adversaries = emberVaultLayout.adversaries.map((row) => ({ ...row, threatId: threats[row.id] }));

function starterTemplate(templateId: string) {
  const template = dnd5eSrdCharacterTemplate(templateId);
  if (!template) throw new Error(`Missing starter character template: ${templateId}`);
  return template;
}

export async function seedDemoPresentation(store: StateStore, ingest: IngestDemoAsset): Promise<boolean> {
  const campaignId = "camp_demo";
  const sceneId = "scn_vault_entry";
  const { state } = store;
  const campaign = state.campaigns.find((candidate) => candidate.id === campaignId);
  const scene = state.scenes.find((candidate) => candidate.id === sceneId && candidate.campaignId === campaignId);
  const sceneTokens = state.tokens.filter((token) => token.sceneId === sceneId);
  const [valenToken] = sceneTokens;
  const valen = state.actors.find((actor) => actor.id === "act_valen" && actor.campaignId === campaignId);
  const mira = state.actors.find((actor) => actor.id === "act_generic_demo" && actor.campaignId === campaignId);
  if (!campaign || !scene || !valen || !mira || scene.name !== "Vault Entry" || scene.backgroundAssetId || scene.metadata.demoPresentationVersion) return false;
  if (scene.updatedAt !== scene.createdAt || sceneTokens.length !== 1 || valenToken?.id !== "tok_valen" || valenToken.actorId !== valen.id || valenToken.updatedAt !== valenToken.createdAt) return false;

  // Keep the demo seat and token, but give Valen the same level-one loadout as a new adventure.
  const fighter = starterTemplate("fighter");
  valen.data = structuredClone(fighter.data);
  state.items.push(...createTemplateItems(campaignId, valen, fighter));
  await populateVault(store, campaign, scene, valenToken, valen, mira, ingest, emberVaultId);
  scene.metadata.demoPresentationVersion = 1;
  return true;
}

/** Construct a new adventure in a private staging store before publishing the campaign. */
export async function buildEmberVaultStarter(
  store: StateStore, campaign: Campaign, ingest: IngestDemoAsset,
  createItems: (campaignId: string, actor: Actor, template: CharacterTemplate) => Item[],
) {
  const campaignId = campaign.id;
  const scene: Scene = createTimestamped("scn", {
    campaignId, name: "Vault Entry", width, height, gridType: "square", gridSize, active: true, sortOrder: 1,
    walls: [], lights: [], fog: [], fogHistory: [], annotations: [], metadata: { starterAdventure: "ember-vault" },
  });
  store.state.scenes.push(scene);
  function hero(name: string, templateId: string): Actor {
    const template = starterTemplate(templateId);
    const actor = createTimestamped("act", { campaignId, type: "character" as const, systemId: template.systemId,
      name, data: structuredClone(template.data), permissions: {}, characterClaimOffered: true });
    store.state.actors.push(actor);
    store.state.items.push(...createItems(campaignId, actor, template));
    return actor;
  }
  const valen = hero(valenStart.name, "fighter");
  const mira = hero(miraStart.name, "rogue");
  const valenToken: Token = createTimestamped("tok", {
    sceneId: scene.id, actorId: valen.id, name: valen.name, layer: "player", disposition: "friendly",
    x: valenStart.x, y: valenStart.y, width: gridSize, height: gridSize, rotation: 0, hidden: false, locked: false,
    visionEnabled: true, visionRadius, metadata: {},
  });
  store.state.tokens.push(valenToken);
  const { encounter, miraToken } = await populateVault(store, campaign, scene, valenToken, valen, mira, ingest, createId);
  encounter.partyActorIds = [valen.id, mira.id];
  encounter.tokenIds.unshift(valenToken.id, miraToken.id);
  encounter.systemId = campaign.defaultSystemId;
  encounter.threats = adversaries.map((monster) => ({ id: monster.threatId, count: 1 }));
  return scene;
}

/**
 * Builds the adventure privately, files included, and returns the step that publishes it into the live state.
 * Nothing is visible until then. `transaction` removes the files if it never happens.
 */
export async function stageEmberVaultStarter(
  storage: Pick<AssetStorage, "put" | "delete">, campaign: Campaign, userId: string,
  ingest: (target: StateStore, writer: Pick<AssetStorage, "put">, campaignId: string, name: string, bytes: Buffer, kind: "starter") => Promise<MapAsset>,
  onTransaction: (transaction: ArchiveAssetRestoreTransaction) => void,
) {
  const staged = new MemoryStateStore(emptyState());
  const { writer, transaction } = stageVaultAssets(storage);
  onTransaction(transaction);
  const scene = await buildEmberVaultStarter(staged, campaign, (id, name, bytes) => ingest(staged, writer, id, name, bytes, "starter"), createTemplateItems);
  appendSceneActivationHistory(scene, { activatedAt: scene.createdAt, activatedByUserId: userId, deactivatedSceneIds: [], source: "create" });
  return {
    scene,
    publish({ state }: StateStore) {
      state.assets.push(...staged.state.assets);
      state.scenes.push(scene);
      state.tokens.push(...staged.state.tokens);
      state.actors.push(...staged.state.actors);
      state.items.push(...staged.state.items);
      migrateDnd5eSrdStoredArmorClassIntent(state, { actorIds: staged.state.actors.map((actor) => actor.id), initiatedByUserId: userId });
      state.encounters.push(...staged.state.encounters);
      state.handouts.push(...staged.state.handouts);
    },
  };
}

function addAdventureHook(store: StateStore, campaign: Campaign) {
  const handout = normalizeHandout(createTimestamped("hnd", {
    campaignId: campaign.id, title: "The Ember Key", visibility: "public", tags: ["adventure"], assetIds: [],
    body: "At dawn the mountain vents will open. Bring the ember key from the inner vault to the village before the warning bell falls silent. You enter from the south. A sentinel watches the crossing, and a blue ward marks the key chamber to the northeast.",
    createdBy: campaign.ownerUserId, updatedBy: campaign.ownerUserId,
  }) satisfies Handout);
  store.state.handouts.push(handout);
}

async function populateVault(store: StateStore, campaign: Campaign, scene: Scene, valenToken: Token, valen: Actor, mira: Actor, ingest: IngestDemoAsset, recordId: (prefix: string, slug: string) => string) {
  const { state } = store;
  const campaignId = campaign.id;
  const sceneId = scene.id;
  async function load(name: string, title: string): Promise<MapAsset> {
    return ingest(campaignId, title, await readFile(new URL(`../demo-art/${name}.webp`, import.meta.url)));
  }

  const background = await load("ember-vault", "Ember Vault.webp");
  const valenPortrait = await load(valenStart.id, valenStart.name + ".webp");
  const miraPortrait = await load(miraStart.id, miraStart.name + ".webp");
  const monsters = [];
  for (const monster of adversaries) {
    const data = dnd5eSrdMonsterActorData(monster.threatId);
    if (!data) throw new Error(`Missing bundled demo monster: ${monster.threatId}`);
    monsters.push({ ...monster, data, art: await load(monster.id, `${monster.name}.webp`) });
  }

  const timestamp = nowIso();
  const timestamps = { createdAt: timestamp, updatedAt: timestamp };
  Object.assign(scene, {
    ...emberVaultGeometry(recordId),
    backgroundAssetId: background.id,
    metadata: { ...scene.metadata, gridOverlayVisible: true, mapCalibrationComplete: true, mapCalibrationCompletedAt: timestamp },
    updatedAt: timestamp
  });

  const tokenDefaults = { sceneId, width: gridSize, height: gridSize, rotation: 0, layer: "player", hidden: false, locked: false, metadata: {} } as const;
  valen.imageAssetId = valenPortrait.id;
  mira.imageAssetId = miraPortrait.id;
  Object.assign(valenToken, { x: valenStart.x, y: valenStart.y, width: gridSize, height: gridSize, visionRadius, imageAssetId: valenPortrait.id, updatedAt: timestamp });
  const miraToken: Token = {
    ...tokenDefaults, ...timestamps, id: recordId("tok", "ember_vault_mira"), actorId: mira.id, name: mira.name, x: miraStart.x, y: miraStart.y,
    visionEnabled: true, visionRadius, disposition: "friendly", imageAssetId: miraPortrait.id
  };
  state.tokens.push(miraToken);
  const hostileTokens: Token[] = [];
  for (const monster of monsters) {
    const actor: Actor = {
      ...timestamps, id: recordId("act", `ember_vault_${monster.id}`), name: monster.name, campaignId,
      type: "monster", systemId: campaign.defaultSystemId, imageAssetId: monster.art.id,
      data: structuredClone(monster.data), permissions: {}
    };
    const token: Token = {
      ...tokenDefaults, ...timestamps, id: recordId("tok", `ember_vault_${monster.id}`), actorId: actor.id, name: monster.name,
      x: monster.x, y: monster.y, visionEnabled: false, visionRadius: 0, disposition: "hostile", imageAssetId: monster.art.id
    };
    state.actors.push(actor);
    state.tokens.push(token);
    hostileTokens.push(token);
  }
  const encounter: Encounter = {
    ...timestamps, id: recordId("enc", "ember_vault_watch"), campaignId, name: "The Vault Watch",
    summary: "A sentry and scout watch the crossing while an ash elemental guards the inner vault.",
    tokenIds: hostileTokens.map((token) => token.id)
  };
  state.encounters.push(encounter);
  addAdventureHook(store, campaign);
  return { encounter, miraToken };
}
