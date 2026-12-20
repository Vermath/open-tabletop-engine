import { createHash } from "node:crypto";
import type { TableDisplayResponse } from "@open-tabletop/api-contracts";
import { createTimestamped, type Combat, type MapAsset, type Scene, type Token, type VisionSnapshot } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const playerId = "usr_no_owned_tokens";
const gmId = "usr_demo_gm";
const gm = { "x-user-id": gmId };
const url = `/api/v1/campaigns/${campaignId}/table-display`;
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function fixture() {
  const store = new MemoryStateStore();
  const { state } = store;
  state.users.push(createTimestamped("usr", { id: playerId, displayName: "New player" }));
  state.organizationMembers.push(createTimestamped("om", { organizationId: "org_demo", userId: playerId, role: "member" }));
  state.members.push(createTimestamped("mem", { campaignId, userId: playerId, role: "player" }));
  const scene = state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
  scene.metadata = { notes: "DISPLAY_PRIVATE_PREP", generatedBackgroundPrompt: "DISPLAY_PRIVATE_PROMPT" };
  scene.permissions = { DISPLAY_PRIVATE_USER: ["scene.update"] };
  scene.activationHistory![0]!.previousActiveSceneId = "DISPLAY_PRIVATE_PRIOR_SCENE";
  scene.fog = [{ id: "center", x: 500, y: 300, radius: 150, hidden: false }];
  scene.backgroundAssetId = "background";
  scene.difficultTerrain = [createTimestamped("terrain", {
    sceneId: scene.id, label: "Rubble", surface: "rubble" as const, createdByUserId: "DISPLAY_PRIVATE_USER",
    points: [{ x: 100, y: 20 }, { x: 200, y: 20 }, { x: 200, y: 70 }],
  })];
  const prep = { ...scene, active: false, id: "prep", name: "DISPLAY_PRIVATE_SCENE" };
  state.scenes.push(prep);
  function art(id: string): MapAsset {
    return createTimestamped("art", {
      id, campaignId, name: "DISPLAY_PRIVATE_FILENAME", mimeType: "image/png", url: "/DISPLAY_PRIVATE_STORAGE_PATH",
      sizeBytes: 40, storage: { key: "DISPLAY_PRIVATE_KEY", provider: "local" },
    });
  }
  state.assets.push(art("background"), art("mini"), art("DISPLAY_PRIVATE_ART"));
  const token: Token = {
    ...state.tokens.find((candidate) => candidate.id === "tok_valen")!, x: 450, y: 250, width: 50, height: 50, imageAssetId: "mini",
    name: "Brass knight", metadata: { secret: "DISPLAY_PRIVATE_METADATA" }, notes: "DISPLAY_PRIVATE_NOTES",
    ownerUserIds: [gmId], visionEnabled: true, visionRadius: 950,
  };
  state.tokens = [
    token,
    { ...token, x: 525, id: "second", name: "Hawk" },
    { ...token, x: 900, y: 50, id: "DISPLAY_PRIVATE_IN_FOG", imageAssetId: "DISPLAY_PRIVATE_ART" },
    { ...token, id: "DISPLAY_PRIVATE_HIDDEN", hidden: true },
    { ...token, id: "DISPLAY_PRIVATE_GM", layer: "gm" },
    { ...token, id: "DISPLAY_PRIVATE_PREP_TOKEN", sceneId: prep.id },
  ];
  const annotation = createTimestamped("ann", {
    sceneId: scene.id, kind: "drawing" as const, createdByUserId: gmId,
    label: "Exit", color: "#ffffff", points: [{ x: 450, y: 305 }, { x: 485, y: 305 }],
    affectedTokenIds: [token.id, "DISPLAY_PRIVATE_GM"],
  });
  scene.annotations = [annotation, { ...annotation, id: "secret", visibility: "gm", label: "DISPLAY_PRIVATE_ROUTE" }];
  const combat: Combat = createTimestamped("combat", {
    campaignId, active: true, round: 3, turnIndex: 0,
    combatants: [token.id, "second", "DISPLAY_PRIVATE_IN_FOG", "DISPLAY_PRIVATE_HIDDEN"].map((tokenId, index) => ({
      id: `competitor-${index}`, tokenId, name: "DISPLAY_PRIVATE_COMBAT_LABEL", initiative: 18 - index, defeated: false,
    })),
  });
  state.combats = [combat];
  const app = await buildApp({
    store, rateLimit: { enabled: false },
    assetStorage: {
      provider: "local",
      read: async (asset) => Buffer.from("art:" + asset.id),
      put: async () => { throw new Error("Unexpected write"); },
      delete: async () => { throw new Error("Unexpected delete"); },
    },
  });
  apps.push(app);
  const read = async () => {
    const response = await app.inject({ method: "GET", url, headers: gm });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body).not.toContain("DISPLAY_PRIVATE_");
    return response.json<TableDisplayResponse>();
  };
  const player = async () => {
    const response = await app.inject({ method: "GET", url: `/api/v1/campaigns/${campaignId}/snapshot`, headers: { "x-user-id": playerId } });
    expect(response.statusCode).toBe(200);
    return response.json<{ scenes: Scene[]; tokens: Token[]; vision: VisionSnapshot }>();
  };
  return { app, state, read, player, scene, prep, combat };
}

describe("table display", () => {
  it("projects the same active scene, sight, public annotations and token set as a player with no owned tokens", async () => {
    const { read, player, state } = await fixture();
    const expected = await player();
    const before = structuredClone({ ...state, auditLogs: [] });
    const response = await read();
    expect(response).toMatchObject({ readOnly: true, campaignId });
    expect(Object.keys(response).sort()).toEqual(["board", "campaignId", "readOnly"]);
    const board = response.board!;
    expect(Object.keys(board).sort()).toEqual(["assets", "scene", "tokens", "turn", "vision"]);
    expect(board.scene.id).toBe(expected.scenes[0]!.id);
    expect(board.vision).toEqual({ ...expected.vision, userId: "table-display" });
    expect(board.tokens.map((token) => token.id)).toEqual(expected.tokens.map((token) => token.id));
    expect(board.tokens.map((token) => token.name)).toEqual(["Brass knight", "Hawk"]);
    expect(board.scene.annotations.map((entry) => entry.id)).toEqual(expected.scenes[0]!.annotations.map((entry) => entry.id));
    expect(board.scene.metadata).toEqual({ gridOverlayVisible: false });
    expect(board.scene.difficultTerrain).toMatchObject([{ surface: "rubble", createdByUserId: "table-display" }]);
    expect(board.assets.map((asset) => asset.url)).toEqual(["/api/v1/assets/background/blob?tableDisplay=true", "/api/v1/assets/mini/blob?tableDisplay=true"]);
    for (const token of board.tokens) {
      expect(token).not.toHaveProperty("ownerUserIds");
      expect(token).not.toHaveProperty("actorId");
      expect(token).toMatchObject({ visionEnabled: false, locked: true });
    }
    expect(board.turn).toEqual({ round: 3, currentTokenId: "tok_valen", nextTokenId: "second" });
    expect({ ...state, auditLogs: [] }).toEqual(before);
  });

  it("projects public overhead art, weather and managed videos, withholding all cue text and private layers", async () => {
    const { app, state, scene, read, player } = await fixture();
    const background = state.assets.find((asset) => asset.id === "background")!;
    background.mimeType = "video/webm";
    background.video = { width: 256, height: 144, durationMs: 2000 };
    state.assets.push({ ...state.assets.find((asset) => asset.id === "mini")!, id: "tower" });
    scene.weather = { kind: "rain", intensity: 37 };
    scene.daylight = "dusk";
    const roof = {
      id: "roof", kind: "image" as const, audience: "players" as const, x: 430, y: 225, width: 160, height: 135,
      imageAssetId: "tower", label: "DISPLAY_PRIVATE_ROOF", entryText: "DISPLAY_PRIVATE_TRIGGER",
    };
    scene.foregroundTiles = [
      roof,
      { ...roof, kind: "cue", imageAssetId: undefined, id: "DISPLAY_PRIVATE_CUE" },
      { ...roof, audience: "gm", id: "DISPLAY_PRIVATE_ROOF", imageAssetId: "DISPLAY_PRIVATE_ART" },
    ];
    const { board } = await read();
    expect(board!.scene.foregroundTiles).toEqual((await player()).scenes[0]!.foregroundTiles);
    expect(board!.scene.foregroundTiles).toMatchObject([{ id: "roof", label: "Roof" }]);
    expect(board!.scene.weather).toEqual(scene.weather);
    expect(board!.scene.daylight).toBe("dusk");
    expect(board!.tokens).toEqual([]);
    expect(board!.turn).toBeUndefined();
    expect(board!.assets.map(({ id }) => id)).toEqual(["background", "tower"]);
    const [movie, tower] = board!.assets;
    expect(movie).toMatchObject({ video: background.video, mimeType: background.mimeType, sizeBytes: background.sizeBytes });
    const blob = (url: string) => app.inject({ method: "GET", url, headers: gm });
    expect((await blob(movie!.url)).headers["content-type"]).toContain("video/webm");
    expect((await blob(tower!.url)).body).toBe("art:tower");
    expect((await blob("/api/v1/assets/mini/blob?tableDisplay=true")).statusCode).toBe(404);
    scene.foregroundTiles[0] = { ...roof, lifted: true };
    const lifted = (await read()).board!;
    expect(lifted.vision.foreground).toEqual({ raisedTileIds: ["roof"], entries: [] });
    expect(lifted.tokens.map((token) => token.name)).toEqual(["Brass knight", "Hawk"]);
    scene.foregroundTiles[0] = { ...roof, audience: "gm" };
    expect((await read()).board!.assets.some(({ id }) => id === "tower")).toBe(false);
    expect((await blob(tower!.url)).statusCode).toBe(404);
    delete scene.backgroundAssetId;
    expect((await blob(movie!.url)).statusCode).toBe(404);
    expect((await read()).board!.assets.map(({ id }) => id)).toEqual(["mini"]);
  });

  it("checks every display blob against the current session, scene and visibility, including after revocation", async () => {
    const { app, scene, state, read } = await fixture();
    const { url } = (await read()).board!.assets.find((asset) => asset.id === "mini")!;
    const blob = (headers: Record<string, string> = gm, path = url) => app.inject({ method: "GET", url: path, headers });
    const allowed = await blob();
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers["cache-control"]).toContain("no-store");
    expect(allowed.body).toBe("art:mini");
    expect((await blob({})).statusCode).toBe(401);
    expect((await blob({ "x-user-id": playerId })).statusCode).toBe(403);
    for (const parameter of ["&userId=usr_demo_gm", "&signature=invalid", "&presentationId=ignored", "&tableDisplay=true"]) {
      expect((await blob(gm, url + parameter)).statusCode).toBe(400);
    }
    scene.visibilityMode = "dynamic";
    expect((await blob()).statusCode).toBe(404);
    scene.visibilityMode = "fog";
    scene.active = false;
    expect((await blob()).statusCode).toBe(404);
    scene.active = true;
    state.members = state.members.filter((member) => member.userId !== gmId);
    state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user", subjectId: gmId, permissions: ["scene.read", "token.read", "campaign.update", "scene.update"],
    }));
    expect((await blob()).statusCode).toBe(403);
  });

  it("never borrows personal sight or extra permissions from a real account, including an observer", async () => {
    const { read, player, state, scene } = await fixture();
    scene.visibilityMode = "dynamic";
    state.tokens[0]!.ownerUserIds = ["table-display"];
    state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "role", subjectId: "observer", permissions: ["scene.update", "token.reveal", "combat.manage"],
    }));
    const expected = await player();
    const { board } = await read();
    expect(expected.tokens).toEqual([]);
    expect(board!.tokens).toEqual([]);
    expect(board!.vision).toEqual({ ...expected.vision, userId: "table-display" });
    expect(board!.vision.polygons.some((polygon) => polygon.source === "token")).toBe(false);
    expect(board!.vision.fogActive).toBe(true);
    expect(board!.turn).toBeUndefined();
    expect(board!.assets.map((asset) => asset.id)).toEqual(["background"]);
  });

  it("does not guess which combatant is acting if the current or next initiative entry is hidden", async () => {
    const { read, combat } = await fixture();
    combat.combatants[0]!.hidden = true;
    expect((await read()).board!.turn).toEqual({ round: 3, nextTokenId: "second" });
    combat.combatants[1]!.hidden = true;
    expect((await read()).board!.turn).toBeUndefined();
    combat.combatants[0]!.hidden = false;
    expect((await read()).board!.turn).toEqual({ round: 3, currentTokenId: "tok_valen" });
  });

  it("only shows active scenes, even during a transition or when given a scene or viewer override", async () => {
    const { app, scene, prep, read } = await fixture();
    const requested = await app.inject({ method: "GET", url: `${url}?sceneId=prep&userId=${gmId}`, headers: gm });
    expect(requested.json()).toEqual(await read());
    scene.active = false;
    expect(await read()).toEqual({ readOnly: true, campaignId });
    prep.active = true;
    prep.name = "New room";
    const result = await app.inject({ method: "GET", url, headers: gm });
    expect(result.json().board.scene).toMatchObject({ id: prep.id, name: prep.name });
    expect(result.json().board.tokens).toHaveLength(1);
  });

  it("skips deleted art, foreign campaign assets and indirect references to a different managed image", async () => {
    const { state, read } = await fixture();
    state.assets.find((asset) => asset.id === "background")!.lifecycle = { status: "deleted" };
    const mini = state.assets.find((asset) => asset.id === "mini")!;
    mini.campaignId = "other";
    expect((await read()).board!.assets).toEqual([]);
    mini.campaignId = campaignId;
    delete mini.storage;
    mini.url = "/api/v1/assets/DISPLAY_PRIVATE_ART/blob";
    expect((await read()).board!.assets).toEqual([]);
    mini.url = "https://art.example.test/brass.png";
    expect((await read()).board!.assets[0]?.url).toBe(mini.url);
  });

  it("rejects anonymous, non-manager, delegated-only, revoked and archived access", async () => {
    const { app, state, scene, read } = await fixture();
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const asPlayer = () => app.inject({ method: "GET", url, headers: { "x-user-id": playerId } });
    expect((await asPlayer()).statusCode).toBe(403);
    scene.permissions = { [playerId]: ["scene.update"] };
    state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user", subjectId: playerId, permissions: ["campaign.update"],
    }));
    expect((await asPlayer()).statusCode).toBe(403);
    await read();
    const campaign = state.campaigns.find((campaign) => campaign.id === campaignId)!;
    campaign.archivedAt = new Date().toISOString();
    expect((await app.inject({ method: "GET", url, headers: gm })).statusCode).toBe(404);
    delete campaign.archivedAt;
    state.members = state.members.filter((member) => member.userId !== gmId);
    const denied = await app.inject({ method: "GET", url, headers: gm });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).not.toHaveProperty("board");
  });

  it("rechecks the requester's active organization on every read", async () => {
    const { app, state } = await fixture();
    const other = { ...state.organizations[0]!, id: "other", name: "Other organization" };
    state.organizations.push(other);
    state.organizationMembers.push(createTimestamped("om", { organizationId: other.id, userId: gmId, role: "owner" }));
    const token = "ots_test_table_display";
    const session = createTimestamped("sess", {
      userId: gmId, tokenHash: `sha256:${createHash("sha256").update(token).digest("hex")}`,
      activeOrganizationId: "org_demo", expiresAt: "2099-01-01T00:00:00.000Z", lastSeenAt: new Date().toISOString(),
    });
    state.sessions.push(session);
    const request = () => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });
    expect((await request()).statusCode).toBe(200);
    session.activeOrganizationId = other.id;
    expect((await request()).statusCode).toBe(403);
  });
});
