import { emberVaultGeometry, emberVaultId, emberVaultLayout } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import {
  blankCanvasDemoCampaignId, blankCanvasDemoSceneId, blankCanvasDemoSystemId, blankCanvasDemoUserId,
  createBlankCanvasDemoAsset, createBlankCanvasDemoSnapshot,
} from "./blank-canvas-demo.js";
import { relayMount } from "./table-path.js";
import background from "../../api/demo-art/ember-vault.webp?url";
import valen from "../../api/demo-art/valen.webp?url";
import mira from "../../api/demo-art/mira.webp?url";
import sentry from "../../api/demo-art/sentry.webp?url";
import scout from "../../api/demo-art/scout.webp?url";
import elemental from "../../api/demo-art/elemental.webp?url";

const cast = {
  valen: { url: valen, bytes: 67_714, hp: 24, ac: 16, scores: [16, 12, 14, 10, 13, 11], notes: "Front guard. Try a Strength check at the gate." },
  mira: { url: mira, bytes: 65_432, hp: 18, ac: 14, scores: [11, 16, 12, 14, 13, 15], notes: "Pathfinder. Try a Dexterity check to slip past the watch." },
  sentry: { url: sentry, bytes: 62_404, hp: 16, ac: 15, scores: [15, 9, 16, 7, 11, 8], notes: "The sentry follows the sound of iron on stone." },
  scout: { url: scout, bytes: 63_052, hp: 8, ac: 13, scores: [9, 15, 10, 12, 14, 11], notes: "The scout watches the eastern crossing." },
  elemental: { url: elemental, bytes: 74_980, hp: 12, ac: 12, scores: [11, 14, 12, 13, 9, 15], notes: "A flicker of ash guards the inner vault." },
} as const;

/** The local demo shares the starter's map, but has a fresh, anonymous seat
 * and simple generic-fantasy actors. All assets come from this web build. */
export function createVaultDemoSnapshot(timestamp = new Date().toISOString(), site: Pick<Location, "origin" | "pathname"> = globalThis.location): Snapshot {
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const { width, height, gridSize, visionRadius, heroes, adversaries } = emberVaultLayout;
  const title = "The Ember Vault";
  Object.assign(snapshot.workspaceDefaults!, { name: title, defaultSceneName: title, defaultSceneWidth: width, defaultSceneHeight: height, defaultSceneGridSize: gridSize });
  Object.assign(snapshot.campaigns[0]!, { name: title, description: "Recover the ember key from the blue ward before dawn." });

  function art(id: string, name: string, source: string, sizeBytes: number, image = { width: 512, height: 512 }) {
    // Root-relative asset URLs otherwise follow a separately hosted API.
    const mount = relayMount(site?.pathname ?? "/");
    const url = site && new URL(source, site.origin + mount + "/");
    if (url && mount && !url.pathname.startsWith(mount + "/")) url.pathname = mount + url.pathname;
    const asset = createBlankCanvasDemoAsset({
      id: emberVaultId("ast", "ember_vault_" + id), name: name + ".webp", mimeType: "image/webp",
      url: url?.href ?? source, sizeBytes, folder: title, timestamp,
    });
    snapshot.assets.push({ ...asset, image });
    return asset.id;
  }

  Object.assign(snapshot.scenes[0]!, emberVaultGeometry(), {
    name: title, backgroundAssetId: art("map", "Ember Vault", background, 551_838, { width, height }),
    metadata: { starterAdventure: "ember-vault", gridOverlayVisible: true, mapCalibrationComplete: true, mapCalibrationCompletedAt: timestamp },
  });
  const times = { createdAt: timestamp, updatedAt: timestamp };
  for (const { id, name, x, y } of [...heroes, ...adversaries]) {
    const friendly = heroes.some((hero) => hero.id === id);
    const { url, bytes, hp, ac, scores, notes } = cast[id];
    const [strength, dexterity, constitution, intelligence, wisdom, charisma] = scores;
    const imageAssetId = art(id, name, url, bytes);
    const actorId = emberVaultId("act", "ember_vault_" + id);
    snapshot.actors.push({
      ...times, id: actorId, campaignId: blankCanvasDemoCampaignId, name, imageAssetId, systemId: blankCanvasDemoSystemId,
      type: friendly ? "character" : "monster", permissions: {}, ...(friendly && { ownerUserId: blankCanvasDemoUserId }),
      data: { attributes: { strength, dexterity, constitution, intelligence, wisdom, charisma }, hp: { current: hp, max: hp }, armorClass: ac, speed: 30, conditions: [] },
    });
    snapshot.tokens.push({
      ...times, id: emberVaultId("tok", "ember_vault_" + id), sceneId: blankCanvasDemoSceneId, actorId,
      name, imageAssetId, notes, x, y, width: gridSize, height: gridSize, rotation: 0, layer: "player",
      disposition: friendly ? "friendly" : "hostile", visionEnabled: friendly, visionRadius: friendly ? visionRadius : 0,
      hidden: false, locked: false, metadata: {},
    });
  }
  return snapshot;
}
