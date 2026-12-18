import { afterEach, describe, expect, it, vi } from "vitest";
import type { Actor, MapAsset, Scene, Token, VisionPolygon } from "@open-tabletop/core";
import { apiCheckMapAsset, getSessionTransportEpoch, type CampaignMemberInfo, type CampaignSessionInfo, type Snapshot } from "./api.js";
import type { PlayerPreviewContext, PlayerPreviewResponse } from "./player-preview.js";
import { checkResources, checkScenes, checkSeat, checkSeats, checkSessionLinks } from "./session-check.js";
import { sessionCheckContext, type SessionCheckSource } from "./session-check-navigation.js";
import { checkRevision, runSeatChecks, validatedBoard } from "./session-check-previews.js";

const time = "2026-10-03T12:00:00.000Z";
const timestamps = { createdAt: time, updatedAt: time };
const campaignId = "camp";
const scene: Scene = {
  ...timestamps, id: "tower", campaignId, name: "The watchtower", width: 800, height: 600, gridSize: 50,
  gridType: "square", active: false, sortOrder: 3, visibilityMode: "dynamic", walls: [], lights: [], annotations: [], metadata: {}, fog: [],
};
const hero: Actor = {
  ...timestamps, id: "hero", campaignId, systemId: "generic-fantasy", type: "character",
  name: "Tilda", ownerUserId: "p", data: {}, permissions: {},
};
const token: Token = {
  ...timestamps, id: "piece", sceneId: scene.id, name: hero.name, actorId: hero.id, layer: "player",
  x: 100, y: 100, width: 50, height: 50, rotation: 0, disposition: "friendly", hidden: false,
  locked: true, visionEnabled: false, visionRadius: 0, metadata: {},
};
const picture: MapAsset = {
  ...timestamps, id: "art", campaignId, name: "Mosaic", mimeType: "image/webp", url: "/api/v1/assets/art/blob",
  sizeBytes: 123, storage: { provider: "local", key: "art" },
};
const viewer: PlayerPreviewContext = { viewerId: "gm", sceneId: scene.id, campaignId, userId: "p", sessionEpoch: 1 };
const sight: VisionPolygon = {
  id: "vision", source: "token", sourceId: token.id,
  points: [{ x: 50, y: 50 }, { x: 250, y: 50 }, { x: 250, y: 250 }, { x: 50, y: 250 }],
};
const member = (userId: string, role: CampaignMemberInfo["role"] = "player"): CampaignMemberInfo => ({
  ...timestamps, id: "seat-" + userId, campaignId, userId, user: { id: userId, displayName: userId }, role,
  active: true, permissions: role === "player" ? ["token.move"] : [],
});
const presence = {
  campaignId, userId: "p", displayName: "p", role: "player", connectionCount: 2,
  connectedAt: time, lastSeenAt: time, activeSceneIds: [scene.id],
};
const plan: CampaignSessionInfo = {
  ...timestamps, id: "plan", campaignId, number: 2, title: "Through the gate", status: "planned", agenda: "", notes: "",
  sceneIds: [scene.id], encounterIds: [], createdBy: "gm", updatedBy: "gm",
};

function source(overrides: Partial<SessionCheckSource> = {}): SessionCheckSource {
  return { scenes: [scene], tokens: [token], members: [member("p")], actors: [hero], presences: [], assets: [], encounters: [], ...overrides };
}

function response(): PlayerPreviewResponse {
  return {
    readOnly: true, projection: "activation", player: { id: "p", displayName: "p" },
    snapshot: {
      campaign: { id: campaignId, name: "Spring" }, selectedSceneId: scene.id, generatedAt: time,
      scenes: [{ ...scene, active: true }], tokens: [token], actors: [hero], assets: [], chat: [], handouts: [], combats: [],
      vision: { userId: "p", sceneId: scene.id, fogActive: true, polygons: [] },
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("session desk seat checks", () => {
  it("uses only current campaign members, separates presence from membership and counts a connected player once", () => {
    const seats = checkSeats(source({
      members: [member("gm", "owner"), member("p"), member("observer", "observer"), { ...member("inactive"), active: false },
        { ...member("wrong"), campaignId: "elsewhere" }, { ...member("mismatch"), userId: "mismatch-2" }],
      presences: [presence, { ...presence, userId: "observer", connectionCount: 0 }],
    }), scene);
    expect(seats).toMatchObject([
      { online: true, atScene: true, owned: [token], sheets: [hero], expectPiece: true },
      { online: false, atScene: false, owned: [], sheets: [], expectPiece: false },
    ]);
    expect(checkSeat(seats[1]!, scene, response().snapshot).findings).toEqual([]);
  });

  it("does not nag about intentionally blank scenes, observers or a player with direct token control", () => {
    const empty = source({ members: [member("p"), member("guest")], tokens: [{ ...token, layer: "map" }] });
    const board = { ...response().snapshot, tokens: [] };
    for (const seat of checkSeats(empty, scene)) expect(checkSeat(seat, scene, board).findings).toEqual([]);
    const direct = { ...token, actorId: undefined, ownerUserIds: ["guest"], locked: false };
    const [missing, guest] = checkSeats({ ...empty, tokens: [direct] }, scene);
    expect(checkSeat(missing!, scene, board).findings).toMatchObject([{ title: "No piece on this map" }]);
    expect(checkSeat(guest!, { ...scene, visibilityMode: "fog" }, {
      ...board, tokens: [direct], vision: { ...board.vision!, fogActive: false },
    })).toMatchObject({ owned: 1, movable: 1, findings: [] });
    const other = checkSeats(source({ members: [member("p"), member("other")] }), scene)[1]!;
    expect(checkSeat(other, scene, board).findings).toMatchObject([{ title: "No assigned character" }]);
  });

  it("distinguishes GM placement, visible pieces and actual movement permissions", () => {
    const seat = checkSeats(source(), scene)[0]!;
    const board = response().snapshot;
    expect(checkSeat(seat, scene, { ...board, tokens: [] })).toMatchObject({
      visible: 0, owned: 0, movable: 0, findings: [{ title: "No visible piece", target: { tokenId: token.id } }],
    });
    expect(checkSeat(seat, scene, board)).toMatchObject({
      visible: 1, owned: 1, movable: 0, sight: 0, findings: [{ title: "Movement locked" }, { title: "No sight source" }],
    });
    seat.member.permissions = [];
    expect(checkSeat(seat, scene, board).findings[0]).toMatchObject({ title: "Movement unavailable", target: { kind: "people" } });
  });

  it("samples projected vision, counts multiple senses on one source once, and respects darkness and hide fog", () => {
    const seat = checkSeats(source(), scene)[0]!;
    const view = response().snapshot;
    const check = (...polygons: VisionPolygon[]) => checkSeat(seat, scene, {
      ...view, tokens: [{ ...token, locked: false }], vision: { ...view.vision!, polygons },
    });
    const darkvision = { ...sight, senseType: "darkvision" as const };
    expect(check(sight).findings[0]?.title).toBe("Starting positions obscured");
    expect(check(sight, darkvision)).toMatchObject({ movable: 1, sight: 1, findings: [] });
    expect(check(darkvision, { ...sight, source: "fog", mode: "hide" }).findings).toHaveLength(1);
    expect(check(sight, { ...sight, source: "light", lightLevel: "bright" }).findings).toHaveLength(0);
  });

  it("prefers session maps and checks only real saved references and linked encounter rosters", () => {
    const active = { ...scene, id: "live", active: true };
    const data = source({ scenes: [active, scene, { ...scene, id: "outside", campaignId: "other" }],
      encounters: [{ ...timestamps, id: "battle", campaignId, name: "Gate guards", summary: "", tokenIds: [token.id, "lost"] }] });
    expect(checkScenes(data, campaignId, undefined, plan)).toEqual([scene, active]);
    expect(checkScenes(data, campaignId, active.id, plan)).toEqual([active, scene]);
    expect(checkSessionLinks(data, campaignId, plan)).toEqual([]);
    expect(checkSessionLinks(data, campaignId, {
      ...plan, sceneIds: ["outside"], encounterIds: ["none", "battle"],
    }).map((item) => item.title)).toEqual(["Linked scene unavailable", "Linked encounter unavailable", "Gate guards"]);
  });
});

describe("read-only board projection", () => {
  it("rejects a regular preview, another seat, stale scene, private piece or unrelated records", () => {
    expect(validatedBoard(viewer, response())).toMatchObject({ playerId: "p", scene: { active: true } });
    const changes: Array<(data: PlayerPreviewResponse) => void> = [
      (data) => { delete data.projection; },
      (data) => { data.player.id = "different"; },
      (data) => { data.snapshot.campaign.id = "different"; },
      (data) => { data.snapshot.vision!.userId = "gm"; },
      (data) => { data.snapshot.scenes[0]!.active = false; },
      (data) => { data.snapshot.tokens = [{ ...token, layer: "gm" }]; },
      (data) => { data.snapshot.tokens = [{ ...token, hidden: true }]; },
      (data) => { data.snapshot.actors = [{ ...hero, campaignId: "different" }]; },
      (data) => { data.snapshot.assets = [{ ...picture, campaignId: "different" }]; },
      (data) => { data.snapshot.chat = [{} as Snapshot["chat"][number]]; },
      (data) => { data.snapshot.handouts = [{} as PlayerPreviewResponse["snapshot"]["handouts"][number]]; },
    ];
    for (const change of changes) {
      const data = response();
      change(data);
      expect(() => validatedBoard(viewer, data)).toThrow();
    }
  });

  it("limits parallel previews to two and stops queued requests on close", async () => {
    const seats = checkSeats(source({ members: ["p", "q", "r", "s"].map((id) => member(id)) }), scene);
    const stop = new AbortController();
    const requested: string[] = [];
    const pending = runSeatChecks(seats, stop.signal, async ({ member }) => { requested.push(member.userId); });
    expect(requested).toEqual(["p", "q"]);
    stop.abort();
    await pending;
    expect(requested).toEqual(["p", "q"]);
    await runSeatChecks(seats, new AbortController().signal, async ({ member }) => { requested.push(member.userId); });
    expect(requested.slice(2)).toEqual(["p", "q", "r", "s"]);
  });

  it("invalidates results after seat, token or viewer changes without rescanning after a heartbeat", () => {
    const key = (data: SessionCheckSource, viewerId = "gm") =>
      checkRevision({ viewerId, source: data, open: () => false }, scene, checkSeats(data, scene));
    expect(key(source({ presences: [presence] }))).toBe(key(source()));
    expect(key(source({ tokens: [{ ...token, updatedAt: "changed" }] }))).not.toBe(key(source()));
    expect(key(source({ members: [member("p", "observer")] }))).not.toBe(key(source()));
    expect(key(source(), "different")).not.toBe(key(source()));
  });

  it("gates the launcher and opens only campaign-scoped records in the GM workspace", () => {
    const snapshot = {
      ...source({ members: [member("gm", "owner"), member("p")] }),
      session: { user: { id: "gm" } }, membershipScope: { campaignId, userId: "gm", sessionEpoch: getSessionTransportEpoch() },
    } as Snapshot;
    const nav = {
      snapshot, campaignId, currentUserId: "gm", blankCanvasDemoOpen: false, hasPermission: vi.fn(() => true),
      selectWorkspaceMode: vi.fn(() => true), selectManageCategory: vi.fn(() => true), selectScene: vi.fn(() => true),
      selectActor: vi.fn(), selectInspectorTab: vi.fn(), selectTokenLayer: vi.fn(), selectSingleToken: vi.fn(), setAssetSearch: vi.fn(),
    };
    expect(sessionCheckContext({ ...nav, blankCanvasDemoOpen: true })).toBeUndefined();
    expect(sessionCheckContext({ ...nav, currentUserId: "p" })).toBeUndefined();
    expect(sessionCheckContext({ ...nav, campaignId: "another" })).toBeUndefined();
    expect(sessionCheckContext({ ...nav, hasPermission: (value) => value !== "token.reveal" })).toBeUndefined();
    const context = sessionCheckContext(nav)!;
    expect(context.open({ kind: "actor", actorId: "other" })).toBe(false);
    expect(context.open({ kind: "scene", sceneId: "other" })).toBe(false);
    expect(nav.selectWorkspaceMode).not.toHaveBeenCalled();
    expect(context.open({ kind: "scene", sceneId: scene.id, tokenId: token.id })).toBe(true);
    expect(nav.selectScene).toHaveBeenCalledWith(scene.id, "all");
    expect(nav.selectSingleToken).toHaveBeenCalledWith(token.id, hero.id);
    expect(nav.selectWorkspaceMode).toHaveBeenCalledWith("prep");
    expect(context.open({ kind: "people" })).toBe(true);
    expect(nav.selectManageCategory).toHaveBeenCalledWith("people");
    expect(context.open({ kind: "assets", search: "Mosaic" })).toBe(true);
    expect(nav.setAssetSearch).toHaveBeenCalledWith("Mosaic");
  });
});

describe("map media checks", () => {
  const map = { ...scene, backgroundAssetId: picture.id };
  const now = Date.parse(time);
  it("deduplicates managed media and reports missing files, expired art and invalid references", () => {
    const data = source({ assets: [picture], tokens: [{ ...token, imageAssetId: picture.id }],
      actors: [{ ...hero, imageAssetId: picture.id }] });
    expect(checkResources(data, map, now)).toEqual({ findings: [], references: 3, managed: [picture] });
    expect(checkResources(source(), scene, now).findings).toHaveLength(0);
    const invalid: Partial<MapAsset>[] = [
      { campaignId: "another" }, { lifecycle: { status: "deleted" } }, { lifecycle: { status: "active", expiresAt: time } },
      { storage: undefined }, { url: " " }, { mimeType: "audio/mpeg" },
    ];
    for (const change of invalid) {
      const report = checkResources(source({ assets: [{ ...picture, ...change }] }), map, now);
      expect(report.managed).toHaveLength(0);
      expect(report.findings[0]?.title).toBe("Map background");
    }
    const pieces = [{ ...token, x: 995, actorId: "gone" }, { ...token, x: -500, hidden: true }];
    expect(checkResources(source({ tokens: pieces }), scene, now).findings).toHaveLength(2);
  });

  it("checks managed files with authenticated HEAD and never probes an external address", async () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "otte:sessionTransport" ? "cookie" : key === "otte:userId" ? "gm" : null,
      setItem: vi.fn(), removeItem: vi.fn(),
    });
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { headers: { "content-type": "image/webp" } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { headers: { "content-type": "text/html" } }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    await expect(apiCheckMapAsset({ ...picture, url: "https://example.com/art" }, signal)).rejects.toThrow("managed");
    expect(fetch).not.toHaveBeenCalled();
    await expect(apiCheckMapAsset(picture, signal)).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(picture.url, expect.objectContaining({
      signal, method: "HEAD", cache: "no-store", redirect: "error", credentials: "include",
    }));
    await expect(apiCheckMapAsset(picture, signal)).resolves.toBe(false);
    await expect(apiCheckMapAsset(picture, signal)).resolves.toBe(false);
    await expect(apiCheckMapAsset(picture, signal)).rejects.toThrow("permissions");
  });
});
