import {
  createTimestamped, followerRanges, followerRoutes, movementRange, seedState, type MovementGroupMode, type Scene, type Token, type TokenMoveBatchRequest,
  type TokenMoveBatchResult, type TokenMovementPlan, type VisionPoint,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const target = { x: 225, y: 125 };
let scene: Scene;
let token: Token;
let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
beforeEach(async () => {
  const state = seedState();
  scene = state.scenes[0]!;
  token = state.tokens[0]!;
  Object.assign(scene, { gridType: "square", gridSize: 50, width: 500, height: 350, visibilityMode: "fog",
    walls: [], fog: [], lights: [], difficultTerrain: [] });
  Object.assign(token, { x: 50, y: 100, width: 50, height: 50, disposition: "friendly", ownerUserIds: [player] });
  state.tokens = [token];
  state.combats = [];
  store = new MemoryStateStore(state);
  scene = store.state.scenes[0]!;
  token = store.state.tokens[0]!;
  app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
});
afterEach(async () => { await app.close(); });

function prepare(point: VisionPoint = target, settings = { budget: 30, dash: false, via: [] as VisionPoint[] }) {
  const route = movementRange(scene, token, settings).routeTo(point)!;
  const destination = route.points.at(-1)!;
  return {
    expectedSceneUpdatedAt: scene.updatedAt,
    changes: [{ tokenId: token.id, expectedUpdatedAt: token.updatedAt, x: destination.x - token.width / 2, y: destination.y - token.height / 2 }],
    movementPlan: { ...settings, cost: route.cost, route: route.points } satisfies TokenMovementPlan,
  };
}

async function post(payload: object, user = player, key: string = crypto.randomUUID()) {
  const response = await app.inject({
    method: "POST", url: "/api/v1/scenes/" + scene.id + "/tokens/move",
    headers: { "x-user-id": user, "idempotency-key": key }, payload,
  });
  // Rejected writes restore a fresh copy of the stored state.
  scene = store.state.scenes[0]!;
  token = store.state.tokens[0]!;
  return response;
}

function prepareMarch(mode: MovementGroupMode) {
  const follower = { ...token, id: "companion", actorId: undefined, y: 150, name: "Companion" };
  store.state.tokens.push(follower);
  store.save();
  store.flush();
  const input = prepare();
  const outer = movementRange(scene, token, input.movementPlan).routeTo(target)!;
  const fields = followerRanges(scene, [follower], 30, false);
  const path = followerRoutes(scene, token, outer, mode, fields)[0]!.route!;
  const landing = path.points.at(-1)!;
  const group = { mode, leaderTokenId: token.id, followers: [{ tokenId: follower.id, route: path.points, cost: path.cost }] };
  return {
    ...input,
    changes: [{ tokenId: follower.id, expectedUpdatedAt: follower.updatedAt,
      x: landing.x - follower.width / 2, y: landing.y - follower.height / 2 }, ...input.changes],
    movementPlan: { ...input.movementPlan, group },
  };
}

describe("reviewed marching order", () => {
  it("applies reaction avoidance to each follower independently of the leader", async () => {
    const follower = { ...token, id: "companion", actorId: undefined, y: 150, name: "Companion" };
    const enemy = { ...follower, id: "blade", x: 150, y: 200, ownerUserIds: [], disposition: "hostile" as const };
    store.state.tokens.push(follower, enemy);
    store.state.combats.push(createTimestamped("combat", { campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [] }));
    const end = { x: 325, y: 125 };
    const input = prepare(end);
    const outer = movementRange(scene, token, input.movementPlan).routeTo(end)!;
    const party = (avoid: boolean) => {
      const fields = followerRanges(scene, [follower], 30, false, undefined, avoid ? [enemy] : undefined);
      const path = followerRoutes(scene, token, outer, "formation", fields)[0]!.route!;
      return {
        ...input,
        changes: [...input.changes, { tokenId: follower.id, expectedUpdatedAt: follower.updatedAt, x: 300, y: 150 }],
        movementPlan: { ...input.movementPlan, avoidReactions: true, group: {
          leaderTokenId: token.id, mode: "formation", followers: [{ tokenId: follower.id, route: path.points, cost: path.cost }],
        } },
      };
    };
    const reviewed = party(true);
    expect(reviewed.movementPlan.cost).toBe(25);
    expect(reviewed.movementPlan.group.followers[0]?.cost).toBe(25);
    expect((await post(party(false))).statusCode).toBe(400);
    expect((await post(reviewed)).statusCode).toBe(200);
  });

  it.each(["formation", "single-file"] as const)("replays each %s route, commits once and undoes the batch without relying on changes order", async (mode) => {
    const command = prepareMarch(mode);
    const key = crypto.randomUUID();
    const result = await post(command, player, key);
    expect(result.statusCode, result.body).toBe(200);
    const { undo, movedAt } = result.json<TokenMoveBatchResult>();
    expect(store.state.tokens[0]).toMatchObject({ x: 200, y: 100, updatedAt: movedAt });
    expect(store.state.tokens[1]).toMatchObject(mode === "formation" ?
      { x: 200, y: 150, updatedAt: movedAt } : { x: 150, y: 100, updatedAt: movedAt });
    expect((await post(command, player, key)).json()).toEqual(result.json());
    const records = store.state.auditLogs.filter((item) => item.action === "token.move.batch");
    expect(records).toHaveLength(1);
    expect(records[0]?.after).toMatchObject({ movementPlan: command.movementPlan });
    expect(result.body).not.toContain("movementPlan");
    expect((await post(undo)).statusCode).toBe(200);
    expect(store.state.tokens).toMatchObject([{ x: 50, y: 100 }, { x: 50, y: 150 }]);
    expect((await post(undo)).statusCode).toBe(409);
  });

  it("rejects an extra, omitted, duplicated, malformed or reshuffled destination without moving the leader", async () => {
    const input = prepareMarch("formation");
    const { group } = input.movementPlan;
    const follower = group.followers[0]!;
    const invalid: object[] = [
      { ...input, changes: [input.changes[0]] },
      { ...input, changes: [{ ...input.changes[0], x: 150 }, input.changes[1]] },
      ...[{}, { ...group, mode: "single-file" }, { ...group, mode: "unknown" }, { ...group, leaderTokenId: "missing" },
        { ...group, followers: [] }, { ...group, followers: Array(6).fill(follower) }, { ...group, followers: [follower, follower] },
        ...[{ cost: 1 }, { tokenId: token.id }, { tokenId: "unused" }, { route: [follower.route[0]] },
          { route: [follower.route[0], follower.route.at(-1)] }, { extra: true }, { reviewedReactions: ["guess"] },
        ].map((change) => ({ ...group, followers: [{ ...follower, ...change }] })),
      ].map((group) => ({ ...input, movementPlan: { ...input.movementPlan, group } })),
    ];
    for (const payload of invalid) expect((await post(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    expect(store.state.tokens.map(({ x }) => x)).toEqual([50, 50]);
    expect(store.state.auditLogs.filter((item) => item.action === "token.move.batch")).toHaveLength(0);
  });

  it("checks ownership and visibility of every member, including stale locks, doors, fog and concealed barriers", async () => {
    const command = prepareMarch("formation");
    const member = () => store.state.tokens[1]!;
    member().locked = true;
    expect((await post(command)).statusCode).toBe(403);
    expect((await post(command, gm)).statusCode).toBe(400);
    member().locked = false;
    member().ownerUserIds = [];
    expect((await post(command)).statusCode).toBe(403);
    member().ownerUserIds = [player];
    member().hidden = true;
    expect((await post(command)).statusCode).toBe(404);
    member().hidden = false;
    member().updatedAt = "2024-03-01T00:00:00.000Z";
    expect((await post(command)).statusCode).toBe(409);
    member().updatedAt = command.changes[0]!.expectedUpdatedAt;
    scene.fog = [{ id: "hidden-zone", x: 101, y: 175, radius: 3, hidden: false, mode: "hide" }];
    const fog = await post(command);
    expect(fog.statusCode).toBe(400);
    expect(fog.body).not.toContain("hidden-zone");
    scene.fog = [];
    scene.walls = [{ id: "secret-seam", kind: "door", x1: 150, x2: 150, y1: 150, y2: scene.height,
      blocksMovement: true, blocksVision: true, concealed: true, open: false }];
    const door = await post(command);
    expect(door.statusCode).toBe(400);
    expect(door.body).toBe(fog.body);
    expect(store.state.tokens.map(({ x }) => x)).toEqual([50, 50]);
    Object.assign(scene.walls[0]!, { open: true, concealed: false });
    expect((await post(command)).statusCode).toBe(200);
  });

  it("checks follower reactions against visible foes only and omits their identities from audit output", async () => {
    const command: TokenMoveBatchRequest = prepareMarch("formation");
    const enemy = { ...token, id: "follower-threat", actorId: undefined, ownerUserIds: [], y: 200, disposition: "hostile" as const };
    store.state.tokens.push(enemy, { ...enemy, id: "hidden-threat", hidden: true });
    store.state.combats.push(createTimestamped("combat", { campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [] }));
    const missing = await post(command);
    expect(missing.statusCode).toBe(400);
    expect(missing.body).toContain("opportunity");
    expect(missing.body).not.toContain("hidden-threat");
    command.movementPlan!.group!.followers[0]!.reviewedReactions = [enemy.id];
    const reviewed = await post(command);
    expect(reviewed.statusCode, reviewed.body).toBe(200);
    expect(JSON.stringify(store.state.auditLogs.at(-1)?.after)).not.toContain(enemy.id);
    expect(store.state.combats[0]).toMatchObject({ round: 1, turnIndex: 0 });
  });
});

describe("reviewed movement", () => {
  it("uses the latest visible elevations for avoidance without disclosing a hidden foe or changing height", async () => {
    token.elevation = 25;
    const enemy = { ...token, id: "sentry", ownerUserIds: [], actorId: undefined, disposition: "hostile" as const,
      x: 150, y: 50, elevation: 20 };
    store.state.tokens.push(enemy, { ...enemy, id: "private-sentry", elevation: 25, hidden: true });
    store.state.combats.push(createTimestamped("combat", { campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [] }));
    store.save();
    store.flush();
    const claim = prepare({ x: 325, y: 125 });
    const straight = { ...claim, movementPlan: { ...claim.movementPlan, avoidReactions: true } };
    const rejected = await post(straight);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.body).not.toContain("sentry");
    store.state.tokens.find((item) => item.id === enemy.id)!.elevation = 0;
    const approved = await post(straight);
    expect(approved.statusCode, approved.body).toBe(200);
    expect(token).toMatchObject({ x: 300, elevation: 25 });
    const revert = await post(approved.json<TokenMoveBatchResult>().undo);
    expect(revert.statusCode, revert.body).toBe(200);
    expect(token).toMatchObject({ x: 50, elevation: 25 });
  });

  it("routes around visible opponents only, rejects stale detours and never spends a reaction", async () => {
    const end = { x: 325, y: 125 };
    const enemy = { ...token, id: "spear", x: 150, y: 50, actorId: undefined, ownerUserIds: [], disposition: "hostile" as const };
    const hidden = { ...enemy, id: "hidden-ambusher", y: 200, hidden: true };
    store.state.tokens.push(enemy, hidden);
    store.save();
    store.flush();
    const settings = { budget: 30, dash: false, via: [], avoidReactions: true };
    const command = prepare(end);
    const direct = { ...command, movementPlan: { ...command.movementPlan, avoidReactions: true } };
    expect((await post(direct)).statusCode).toBe(400);
    store.state.combats.push(createTimestamped("combat", { campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [] }));
    const combat = structuredClone(store.state.combats[0]!);
    store.save();
    store.flush();
    const directResult = await post(direct);
    expect(directResult.statusCode).toBe(400);
    expect(directResult.body).not.toMatch(/spear|hidden-ambusher/);
    const natural = movementRange(scene, token, settings, undefined, [enemy]).routeTo(end)!;
    const avoid = { ...command, movementPlan: { ...settings, route: natural.points, cost: natural.cost } };
    expect(natural.cost).toBe(25);
    expect((await post(avoid, gm)).statusCode).toBe(400);
    expect((await post({ ...avoid, movementPlan: { ...avoid.movementPlan, avoidReactions: 1 } })).statusCode).toBe(400);
    const foe = () => store.state.tokens.find((piece) => piece.id === enemy.id)!;
    foe().y = 250;
    expect((await post(avoid)).statusCode).toBe(400);
    foe().y = 50;
    const committed = await post(avoid);
    expect(committed.statusCode, committed.body).toBe(200);
    expect(store.state.auditLogs.at(-1)?.after).toMatchObject({ movementPlan: avoid.movementPlan });
    expect((await post(committed.json<TokenMoveBatchResult>().undo)).statusCode).toBe(200);
    expect(store.state.combats[0]).toEqual(combat);
    expect(token.x).toBe(50);
  });

  it("commits the checked wall detour once, records the route and returns an exact guarded inverse", async () => {
    scene.walls = [{ id: "door", kind: "door", x1: 150, x2: 150, y1: 50, y2: 150, blocksVision: false, blocksMovement: true }];
    const command = prepare(target, { budget: 10, dash: true, via: [{ x: 125, y: 175 }] });
    expect(command.movementPlan.cost).toBe(15);
    const key = crypto.randomUUID();
    const result = await post(command, player, key);
    expect(result.statusCode, result.body).toBe(200);
    const { undo, movedAt } = result.json<TokenMoveBatchResult>();
    expect(token).toMatchObject({ updatedAt: movedAt, x: 200, y: 100 });
    expect(undo).toEqual({ undo: true, expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: token.id, x: 50, y: 100, expectedUpdatedAt: movedAt }] });
    expect((await post(command, player, key)).json()).toEqual(result.json());
    const records = store.state.auditLogs.filter((item) => item.action === "token.move.batch");
    expect(records).toHaveLength(1);
    expect(records[0]!.after).toMatchObject({ movementPlan: command.movementPlan });
    expect((await post(undo)).statusCode).toBe(200);
    expect(token).toMatchObject({ x: 50, y: 100 });
    expect((await post(undo)).statusCode).toBe(409);
  });

  it("does not accept cheaper routes, shifted endpoints, unchecked stops or changed movement costs", async () => {
    const command = prepare();
    const illegal = [
      { ...command, movementPlan: null },
      { ...command, changes: [{ ...command.changes[0], x: 201 }] },
      { ...command, changes: [{ ...command.changes[0], x: -5 }] },
      ...[
        { cost: 10 }, { budget: 14.99 }, { dash: 1 }, { route: [command.movementPlan.route[0], target] },
        { via: [{ x: 100, y: 100 }] }, { via: Array(7).fill(target) }, { cost: true }, { blocked: false },
        { route: [target, { x: "invalid", y: 0 }] }, { budget: 301 }, { reviewedReactions: ["enemy", "enemy"] },
      ].map((patch) => ({ ...command, movementPlan: { ...command.movementPlan, ...patch } })),
    ];
    for (const payload of illegal) expect((await post(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    scene.walls = [{ id: "door", kind: "door", x1: 150, x2: 150, y1: 0, y2: 350, blocksVision: false }];
    expect((await post(command)).statusCode).toBe(400);
    scene.walls[0]!.open = true;
    scene.difficultTerrain = [createTimestamped("mud", { sceneId: scene.id, label: "Mud", createdByUserId: gm,
      points: [{ x: 100, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 350 }, { x: 100, y: 350 }] })];
    expect((await post(command)).statusCode).toBe(400);
    expect(store.state.auditLogs.filter(({ action }) => action === "token.move.batch")).toHaveLength(0);
    expect(token.x).toBe(50);
    const updated = prepare();
    expect(updated.movementPlan.cost).toBe(25);
    expect((await post(updated)).statusCode).toBe(200);
  });

  it("enforces ownership, locked pieces, single-token plans and the original scene and token revisions", async () => {
    const command = prepare();
    const other = { ...token, id: "tok_other", actorId: undefined, ownerUserIds: [], name: "Other" };
    store.state.tokens.push(other);
    const otherMove = { ...command.changes[0]!, tokenId: other.id };
    expect((await post({ ...command, changes: [otherMove] })).statusCode).toBe(403);
    expect((await post({ ...command, changes: [...command.changes, otherMove] }, gm)).statusCode).toBe(400);
    token.locked = true;
    expect((await post(command)).statusCode).toBe(403);
    expect((await post(command, gm)).statusCode).toBe(400);
    token.locked = false;
    expect((await post({ ...command, expectedSceneUpdatedAt: "2024-01-01T00:00:00.000Z" })).statusCode).toBe(409);
    token.updatedAt = "2024-01-01T00:00:00.000Z";
    expect((await post(command)).statusCode).toBe(409);
    expect(token.x).toBe(50);
  });

  it("checks the current seat's roof, fog and sight along the whole path, even with a legal endpoint", async () => {
    const command = prepare();
    scene.foregroundTiles = [{ id: "roof", label: "Private", audience: "players", kind: "roof", x: 120, y: 0, width: 10, height: 350 }];
    expect((await post(command)).statusCode).toBe(400);
    scene.foregroundTiles = [];
    scene.visibilityMode = "dynamic";
    expect((await post(command)).statusCode).toBe(400);
    scene.visibilityMode = "fog";
    scene.fog = [{ id: "thin", x: 101, y: 125, radius: 3, hidden: false, mode: "hide" }];
    expect((await post(command)).statusCode).toBe(400);
    expect((await post(command, gm)).statusCode).toBe(200);
  });

  it("applies a GM lock to actor owners, direct owners, drag batches and ruler moves while preserving editor placement", async () => {
    const companion = { ...token, actorId: undefined, ownerUserIds: [player], id: "tok_friend", x: 300 };
    store.state.tokens.push(companion);
    token.ownerUserIds = [];
    token.locked = true;
    expect(store.state.actors.find((actor) => actor.id === token.actorId)?.ownerUserId).toBe(player);
    const patch = async (user: string, fields: object) => {
      const response = await app.inject({
        method: "PATCH", url: "/api/v1/tokens/" + token.id,
        headers: { "x-user-id": user, "idempotency-key": crypto.randomUUID() },
        payload: { expectedUpdatedAt: token.updatedAt, ...fields },
      });
      token = store.state.tokens[0]!;
      return response;
    };
    expect((await patch(player, { x: 150 })).statusCode).toBe(403);
    expect((await patch(player, { locked: false, x: 150 })).statusCode).toBe(403);
    const batch = { expectedSceneUpdatedAt: scene.updatedAt, changes: [
      { tokenId: companion.id, x: 350, y: 100, expectedUpdatedAt: companion.updatedAt },
      { tokenId: token.id, x: 100, y: 100, expectedUpdatedAt: token.updatedAt },
    ] };
    const refused = await post(batch);
    expect(refused.statusCode).toBe(403);
    expect(refused.body).toContain("locked");
    expect(store.state.tokens.map((entry) => entry.x)).toEqual([50, 300]);
    expect((await post(batch, gm)).statusCode).toBe(200);
    expect((await patch(gm, { x: 200, ownerUserIds: [player] })).statusCode).toBe(200);
    expect(token).toMatchObject({ locked: true, x: 200 });
    expect((await patch(player, { y: 200 })).statusCode).toBe(403);
    expect((await patch(gm, { locked: false })).statusCode).toBe(200);
    expect((await patch(player, { y: 200 })).statusCode).toBe(200);
    expect(token).toMatchObject({ locked: false, x: 200, y: 200 });
  });

  it("requires renewed reaction review for a visible opponent, without revealing a private one", async () => {
    store.state.combats.push(createTimestamped("combat", { campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [] }));
    const enemy = { ...token, id: "tok_threat", name: "Visible", actorId: undefined, x: 50, y: 50, ownerUserIds: [], disposition: "hostile" as const };
    const hidden = { ...enemy, hidden: true, id: "tok_secret", name: "Secret" };
    store.state.tokens.push(enemy, hidden);
    const command: TokenMoveBatchRequest = prepare();
    const blocked = await post(command);
    expect(blocked.statusCode).toBe(400);
    expect(blocked.body).toMatch(/opportunity/);
    expect(blocked.body).not.toContain(hidden.id);
    command.movementPlan!.reviewedReactions = [enemy.id];
    const moved = await post(command);
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.body).not.toContain(hidden.id);
    expect(JSON.stringify(store.state.auditLogs.at(-1)?.after)).not.toContain(enemy.id);
  });

  it("retains exact gridless pixels and leaves ordinary movement commands freeform", async () => {
    scene.gridType = "gridless";
    const command = prepare({ x: 89.625, y: 140.25 });
    expect((await post(command)).statusCode).toBe(200);
    expect(token).toMatchObject({ x: 64.625, y: 115.25 });
    scene.walls = [{ id: "wall", x1: 150, x2: 150, y1: 0, y2: 350, blocksVision: false }];
    const free = { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ ...command.changes[0], x: 350, expectedUpdatedAt: token.updatedAt }] };
    expect((await post(free)).statusCode).toBe(200);
    expect(token.x).toBe(350);
  });
});
