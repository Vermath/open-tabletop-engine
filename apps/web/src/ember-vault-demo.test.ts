import { statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankCanvasTableRoll, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { isVaultDemoActor, vaultDemoChecks } from "./ember-vault-actors.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";

const timestamp = "2026-07-17T00:00:00.000Z";
const site = { origin: "https://play.example", pathname: "/" };

describe("Ember Vault trial", () => {
  it("keeps anonymous demo identities and starts each run with an independent playable scene", () => {
    const blank = createBlankCanvasDemoSnapshot(timestamp);
    const game = createVaultDemoSnapshot(timestamp, site);
    expect(game.session?.user).toEqual(blank.session?.user);
    expect(game.campaigns[0]).toMatchObject({ id: blank.campaigns[0]!.id, name: "The Ember Vault", visibility: "private" });
    const scene = game.scenes[0]!;
    expect(scene).toMatchObject({
      id: blank.scenes[0]!.id, active: true, width: 2800, height: 2100, gridSize: 100, gridType: "square",
      name: "The Ember Vault", backgroundAssetId: "ast_ember_vault_map"
    });
    expect(scene.walls).toHaveLength(14);
    expect(scene.lights).toHaveLength(3);
    expect(scene.fog[0]?.mode).toBe("reveal");
    const doors = scene.walls.filter((wall) => wall.kind === "door");
    expect(doors.map((door) => door.id)).toEqual(["wall_ember_vault_upper-door", "wall_ember_vault_lower-door"]);
    expect(doors.every((door) => door.blocksMovement && door.blocksVision && door.open === false)).toBe(true);
    expect(game).toMatchObject({ contentImports: [], proposals: [], chat: [], rolls: [], encounters: [] });
    doors[0]!.open = true;
    game.actors[0]!.data.hp = { current: 0, max: 24 };
    const fresh = createVaultDemoSnapshot(timestamp, site);
    expect(fresh.scenes[0]!.walls.find(({ id }) => id === doors[0]!.id)?.open).toBe(false);
    expect(fresh.actors[0]!.data.hp).toEqual({ current: 24, max: 24 });
    expect(blank.tokens).toEqual([]);
  });

  it.each(["", "/t/tbl_AAAAAAAAAAAAAAAAAAAAAAAA"])("serves the map and five linked portraits from the web mount %s", (mount) => {
    const game = createVaultDemoSnapshot(timestamp, { ...site, pathname: mount + "/game" });
    expect(game.assets).toHaveLength(6);
    for (const asset of game.assets) {
      const url = new URL(asset.url);
      expect(url.origin).toBe(site.origin);
      expect(url.pathname.startsWith(mount + "/")).toBe(true);
      if (mount) expect(url.pathname.slice(mount.length)).not.toContain(mount);
      expect(url.pathname).not.toContain("/api/v1/");
      const art = asset.id === game.scenes[0]!.backgroundAssetId ? "ember-vault" : asset.id.replace("ast_ember_vault_", "");
      expect(asset.sizeBytes).toBe(statSync(resolve(__dirname, "../../api/demo-art/", art + ".webp")).size);
    }
    expect(game.actors).toHaveLength(5);
    expect(game.tokens.map((token) => token.name)).toEqual(["Valen Ash", "Mira Vale", "Cinder Sentry", "Ember Scout", "Ash Elemental"]);
    for (const token of game.tokens) {
      const actor = game.actors.find(({ id }) => id === token.actorId)!;
      expect(isVaultDemoActor(actor)).toBe(true);
      expect(actor.imageAssetId).toBe(token.imageAssetId);
      expect(game.assets.find(({ id }) => id === token.imageAssetId)?.image).toEqual({ width: 512, height: 512 });
      expect(token.visionEnabled).toBe(token.disposition === "friendly");
      expect(token.sceneId).toBe(game.scenes[0]!.id);
    }
  });

  it("uses the local dice engine for generic checks with current scores and conditions", () => {
    const { actors, members } = createVaultDemoSnapshot(timestamp, site);
    const hero = actors[0]!;
    expect(isVaultDemoActor({ ...hero, campaignId: "other" })).toBe(false);
    expect(isVaultDemoActor({ ...hero, id: "other" })).toBe(false);
    expect(isVaultDemoActor({ ...hero, systemId: "other" })).toBe(false);
    expect(vaultDemoChecks(hero)).toHaveLength(6);
    expect(vaultDemoChecks(hero)[0]).toMatchObject({ label: "Strength Check", formula: "1d20+3" });
    expect(vaultDemoChecks(actors[1]!)[1]?.formula).toBe("1d20+3");
    hero.data.conditions = ["poisoned", "blessed"];
    const check = vaultDemoChecks(hero)[0]!;
    expect(check.formula).toBe("2d20kl1+3+1d4");
    const roll = blankCanvasTableRoll({ id: "roll", userId: members[0]!.userId, campaignId: hero.campaignId }, check.formula, "public", check.label);
    expect(roll.total).toBeGreaterThanOrEqual(5);
    expect(roll.total).toBeLessThanOrEqual(27);
  });
});
