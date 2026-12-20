import { Socket } from "node:net";
import { seedState, type LiveTableSignal } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const sceneId = "scn_vault_entry";
const effect = { kind: "effect", sceneId, effect: "bloom", from: { x: 540, y: 360 }, to: { x: 590, y: 330 } };
const reaction = { kind: "reaction", reaction: "idea" };
const sketch = { kind: "sketch", sceneId, points: [effect.from, effect.to], color: "#6bdac0" };

describe("live table signals", () => {
  const close: (() => void)[] = [];
  let app: Awaited<ReturnType<typeof buildApp>>;
  let store: MemoryStateStore;
  beforeEach(async () => {
    store = new MemoryStateStore(seedState());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => {
    for (const disconnect of close.splice(0)) disconnect();
    await app.close();
  });
  async function seat(userId: string) {
    const socket = new Socket();
    const client = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId + "&sceneId=" + sceneId, wsUpgradeContext(socket));
    close.push(() => { client.terminate(); socket.destroy(); });
    const received: LiveTableSignal[] = [];
    const rejected: string[] = [];
    client.on("message", (raw: unknown) => {
      const data = JSON.parse(String(raw));
      if (data.channel === "table.signal") received.push(data);
      if (data.channel === "table.signal.rejected") rejected.push(data.reason);
    });
    const send = (signal: unknown) => client.send(JSON.stringify({ type: "table.signal", signal, userId: gm, displayName: "Fake", campaignId: "other" }));
    return { send, received, rejected };
  }

  it("echoes the server's identity, strips extra fields and never adds campaign history", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const second = await seat(player);
    const original = JSON.stringify(store.state);
    member.send({ ...reaction, secret: "extra" });
    await expect.poll(() => host.received.length).toBe(1);
    expect(host.received[0]).toEqual({
      channel: "table.signal", campaignId: "camp_demo", userId: player, id: expect.any(String),
      displayName: store.state.users.find(({ id }) => id === player)!.displayName, signal: reaction,
    });
    second.send(reaction);
    await expect.poll(() => second.rejected).toEqual(["wait"]);
    expect(member.received).toEqual(host.received);
    expect(second.received).toEqual(host.received);
    expect(JSON.stringify(store.state)).toBe(original);
    const late = await seat(player);
    host.send(effect);
    await expect.poll(() => late.received.length).toBe(1);
    expect(late.received[0]?.signal).toEqual(effect);
  });

  it("sends a player's sketch to viewers, never persisting, relaying text, or replaying", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const original = JSON.stringify(store.state);
    member.send({ ...sketch, label: "Hidden", displayName: "Fake" });
    await expect.poll(() => host.received.length).toBe(1);
    expect(host.received[0]?.signal).toEqual(sketch);
    expect(host.received[0]?.userId).toBe(player);
    expect(member.received).toEqual(host.received);
    member.send(sketch);
    await expect.poll(() => member.rejected).toEqual(["wait"]);
    expect(JSON.stringify(store.state)).toBe(original);
    const late = await seat(player);
    host.send(reaction);
    await expect.poll(() => late.received.length).toBe(1);
    expect(late.received[0]?.signal).toEqual(reaction);
  });

  it.each(["middle", "start", "thin strip", "draft"] as const)("blocks a sketch with a hidden %s in both directions", async (test) => {
    const scene = store.state.scenes.find(({ id }) => id === sceneId)!;
    const points = [effect.from, effect.to];
    if (test === "middle") points.splice(1, 0, { x: 10, y: 10 });
    if (test === "start") points[0] = { x: 10, y: 10 };
    if (test === "draft") scene.active = false;
    if (test === "thin strip") scene.fog.push({
      id: "strip", shape: "polygon", mode: "hide", hidden: false, x: 550, y: 350, radius: 30,
      points: [{ x: 550, y: 320 }, { x: 551, y: 320 }, { x: 551, y: 360 }, { x: 550, y: 360 }],
    });
    const host = await seat(gm);
    const member = await seat(player);
    host.send({ ...sketch, points });
    await expect.poll(() => host.received.length).toBe(1);
    member.send({ ...sketch, points });
    await expect.poll(() => member.rejected).toEqual(["unavailable"]);
    expect(member.received).toEqual([]);
    expect(host.received).toHaveLength(1);
  });

  it("projects only a permitted spotlight to viewers with live sight, without recording a replay", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const before = JSON.stringify(store.state);
    const spotlight = { kind: "spotlight", sceneId, at: effect.to, zoom: 2.5 };
    member.send(spotlight);
    await expect.poll(() => member.rejected).toEqual(["unavailable"]);
    expect(host.received).toEqual([]);
    host.send({ ...spotlight, privateName: "sealed crypt", at: { ...effect.to, hiddenId: "a" } });
    await expect.poll(() => member.received.length).toBe(1);
    expect(member.received[0]?.signal).toEqual(spotlight);
    expect(member.received[0]?.userId).toBe(gm);
    expect(host.received).toEqual(member.received);
    expect(JSON.stringify(store.state)).toEqual(before);
  });

  it("keeps a concealed point off other sockets, and rejects invalid zoom and off-board locations", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const hidden = { kind: "spotlight", sceneId, at: { x: 10, y: 10 }, zoom: 3 };
    host.send({ ...hidden, zoom: 7 });
    host.send({ ...hidden, zoom: .1 });
    host.send({ ...hidden, at: { x: -1, y: 0 } });
    await expect.poll(() => host.rejected).toHaveLength(3);
    host.send(hidden);
    await expect.poll(() => host.received.length).toBe(1);
    expect(member.received).toEqual([]);
  });

  it("checks both ends of the ray against the sender's and audience's view", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const hidden = { x: 10, y: 10 };
    host.send({ ...effect, from: hidden });
    await expect.poll(() => host.received.length).toBe(1);
    member.send({ ...effect, to: hidden });
    await expect.poll(() => member.rejected).toEqual(["unavailable"]);
    expect(member.received).toEqual([]);
    expect(host.received).toHaveLength(1);
  });

  it("does not send a prepared scene to a player or accept a cast there", async () => {
    const scene = store.state.scenes[0]!;
    scene.active = false;
    const host = await seat(gm);
    const member = await seat(player);
    host.send(effect);
    await expect.poll(() => host.received.length).toBe(1);
    member.send(effect);
    await expect.poll(() => member.rejected).toEqual(["unavailable"]);
    expect(member.received).toEqual([]);
    expect(host.received).toHaveLength(1);
  });

  it("rechecks role and membership on every send and never reflects invalid payloads", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    const membership = store.state.members.find((item) => item.userId === player)!;
    membership.role = "observer";
    member.send(reaction);
    host.send({ ...reaction, reaction: "unsupported" });
    host.send({ ...effect, to: { x: 9999999, y: 300 } });
    await expect.poll(() => member.rejected).toEqual(["unavailable"]);
    await expect.poll(() => host.rejected).toEqual(["unavailable", "unavailable"]);
    expect(host.received).toHaveLength(0);
    expect(member.received).toEqual([]);
  });

  it("excludes a removed seat from a new broadcast even before disconnect", async () => {
    const host = await seat(gm);
    const member = await seat(player);
    store.state.members = store.state.members.filter((item) => item.userId !== player);
    host.send(reaction);
    await expect.poll(() => host.received.length).toBe(1);
    expect(member.received).toEqual([]);
  });
});
