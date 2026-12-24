import { Socket } from "node:net";
import { createTimestamped, seedState, type LiveMapMoment, type Token } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { apply, roll, table } from "./fixtures/area-spells.js";
import { duel, gm, player } from "./fixtures/strike-duel.js";
import { freezeMoment, momentForViewer, stepMoment, type MomentDraft } from "./map-moments.js";
import { MemoryStateStore } from "./store.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";

const close: Array<() => void> = [];
afterEach(() => { while (close.length) close.pop()!(); });

async function watch(app: FastifyInstance, userId: string) {
  await app.ready();
  const socket = new Socket();
  const client = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(socket));
  close.push(() => { client.terminate(); socket.destroy(); });
  const seen: LiveMapMoment[] = [];
  client.on("message", (raw: unknown) => {
    const message = JSON.parse(String(raw));
    if (message.channel === "table.moment") seen.push(message);
  });
  return seen;
}

describe("spells and attacks on the map", () => {
  it("shows a blast only once it is applied, and only the creatures each viewer can see", async () => {
    const game = await table();
    const [host, member] = [await watch(game.app, gm), await watch(game.app, player)];
    const cast = await game.start();
    await game.success(gm, roll(cast));
    expect(host).toEqual([]);
    const before = structuredClone({ guard: game.guard.token, caster: game.origin });
    await game.success(gm, apply(await game.pending()));
    await expect.poll(() => [host.length, member.length]).toEqual([1, 1]);
    const at = ({ x, y, width, height }: Token) => ({ x: x + width / 2, y: y + height / 2 });
    const [all, partial] = [host[0]!.moment, member[0]!.moment];
    expect(all).toMatchObject({ kind: "burst", look: "fire", sceneId: game.scene.id, from: at(before.caster), areas: [{ shape: "circle" }] });
    expect(all.marks.map((row) => row.at)).toContainEqual(at(game.hidden.token));
    expect(partial.marks.map((row) => row.at)).toContainEqual(at(before.guard));
    expect(partial.marks.map((row) => row.at)).not.toContainEqual(at(game.hidden.token));
    // Nobody learns names, rolls, saves or hit points from the animation.
    expect(JSON.stringify(member)).not.toMatch(/act_secret|piece-|guard|save|hpAfter/i);
    expect(partial.marks.every(({ result }) => result === "hit")).toBe(true);
  });

  it("never shows where a step out of the dark began", async () => {
    const { store, campaignId, scene, model, frozen } = unlit();
    const piece = { ...model, id: "stepper", x: 700, y: 300, ownerUserIds: [], actorId: undefined };
    store.state.tokens.push(piece);
    const step = frozen(stepMoment(scene, piece, { x: 225, y: 325 }, "misty-step"));
    const pushed = frozen({ campaignId, sceneId: scene.id, kind: "burst", look: "thunder", targets: [{ tokenId: piece.id, result: "hit" }] });
    Object.assign(piece, { x: 200, y: 300 });
    const seen = momentForViewer(store, step);
    expect(seen(gm)).toMatchObject({ from: { x: 725, y: 325 } });
    expect(seen(player)).toMatchObject({ marks: [{ at: { x: 225, y: 325 } }] });
    expect(seen(player)).not.toHaveProperty("from");
    expect(momentForViewer(store, pushed)(gm)).toBeDefined();
    expect(momentForViewer(store, pushed)(player)).toBeUndefined();
  });

  /** The player's own piece sees the left half of the map. A wall hides the rest. */
  function unlit() {
    const store = new MemoryStateStore(seedState());
    const scene = store.state.scenes[0]!;
    const model = store.state.tokens[0]!;
    Object.assign(model, { x: 100, y: 300, visionEnabled: true, visionRadius: 2000, ownerUserIds: [player] });
    scene.visibilityMode = "dynamic";
    scene.daylight = "day";
    scene.fog = [];
    scene.lights = [];
    scene.walls = [{ ...scene.walls[0]!, id: "divide", x1: 500, y1: 0, x2: 500, y2: scene.height, blocksVision: true }];
    const frozen = (draft: MomentDraft) => freezeMoment(store, draft)!;
    return { store, scene, model, frozen, campaignId: scene.campaignId };
  }

  async function fight(...rolls: number[]) {
    const game = await duel(...rolls);
    const { state } = game.store;
    const scene = state.scenes[0]!;
    scene.walls = [];
    scene.fog = [];
    scene.lights = [];
    const model = state.tokens[0]!;
    for (const [index, id] of ["hero", "foe"].entries()) {
      state.tokens.push({ ...createTimestamped("tok", { ...model, name: id, actorId: id, x: 200 + index * scene.gridSize, y: 300, hidden: false }), id: "tok-" + id });
    }
    return { game, host: await watch(game.app, gm), member: await watch(game.app, player) };
  }

  it("swings when a hit is confirmed, never when it is only reviewed", async () => {
    const { game, host, member } = await fight(15, 15);
    expect((await game.review(player)).statusCode).toBe(200);
    expect(host).toEqual([]);
    const committed = await game.apply(player);
    expect(committed.statusCode, committed.body).toBe(200);
    const action = game.store.state.combats[0]!.actions?.find(({ status }) => status === "pending_gm");
    if (action) {
      expect(host).toEqual([]);
      expect((await game.confirm(action)).statusCode).toBe(200);
    }
    await expect.poll(() => [host.length, member.length]).toEqual([1, 1]);
    expect(host[0]!.moment).toMatchObject({ kind: "swing", look: "steel", marks: [{ result: "hit" }] });
    expect(host[0]).toEqual(member[0]);
  });

  it("makes camp when a rest is finished", async () => {
    const { game, host, member } = await fight(2, 2);
    const actor = game.store.state.actors.find(({ id }) => id === "act_generic_demo")!;
    const scene = game.store.state.scenes[0]!;
    const model = game.store.state.tokens[0]!;
    game.store.state.tokens = game.store.state.tokens.filter(({ actorId }) => actorId !== actor.id);
    game.store.state.tokens.push({ ...createTimestamped("tok", { ...model, actorId: actor.id, sceneId: scene.id, x: 300, y: 300, hidden: true }), id: "tok-camp" });
    const rest = await game.app.inject({ method: "POST", url: `/api/v1/campaigns/camp_demo/systems/generic-fantasy/actors/${actor.id}/rest`,
      headers: { "x-user-id": gm }, payload: { restType: "short" } });
    expect(rest.statusCode, rest.body).toBe(200);
    await expect.poll(() => host.length).toBe(1);
    expect(host[0]!.moment).toMatchObject({ kind: "rest", marks: [{ result: "touch" }] });
    // The piece is hidden, so only the GM sees the fire.
    expect(member).toEqual([]);
  });

  it("keeps a hidden roll's animation from the other seats", async () => {
    const { game, host, member } = await fight(2, 2);
    expect((await game.review(gm, { visibility: "gm_only" })).statusCode).toBe(200);
    expect((await game.apply(gm)).statusCode).toBe(200);
    const action = game.store.state.combats[0]!.actions?.find(({ status }) => status === "pending_gm");
    if (action) expect((await game.confirm(action)).statusCode).toBe(200);
    await expect.poll(() => host.length).toBe(1);
    expect(host[0]!.moment.marks[0]!.result).toBe("miss");
    expect(member).toEqual([]);
  });
});
