import { Socket } from "node:net";
import { createTimestamped, type EngineEvent, type Scene } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { missingProposalChangePermission } from "./proposal-changes.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const auth = (who: string, key: string) => ({ "x-user-id": who, "idempotency-key": key });
const mcp = "/api/v1/mcp";

describe("live board authorization and transport", () => {
  it("sends private requests before commit, accepts only the right seat and leaves the writer free", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    await app.ready();
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + gm, wsUpgradeContext(socket));
    const events: EngineEvent[] = [];
    ws.on("message", (raw: unknown) => events.push(JSON.parse(String(raw))));
    try {
      const notified = await app.inject({ method: "POST", url: mcp, payload: { jsonrpc: "2.0", method: "notifications/initialized" } });
      expect(notified.statusCode, notified.body).toBe(202);
      expect(notified.body).toBe("");
      const before = store.state.campaigns[0]!.eventSequence;
      const call = app.inject({ method: "POST", url: mcp, headers: auth(gm, "request-capture"),
        payload: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { campaignId, name: "capture_board_view" } } }).then(r => r);
      await vi.waitFor(() => expect(events.some(e => e.type === "agent.boardCaptureRequested")).toBe(true));
      const event = events.find(e => e.type === "agent.boardCaptureRequested")!;
      expect(event.sequence).toBeUndefined();
      expect(store.state.campaigns[0]!.eventSequence).toBe(before);
      const { requestId, sceneId } = event.payload as { requestId: string; sceneId: string };
      const answer = (who: string) => app.inject({ method: "POST", url: "/api/v1/agent/board-captures/" + requestId,
        headers: auth(who, "respond-capture"),
        payload: { sceneId, dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } });
      expect((await answer(player)).statusCode).toBe(403);
      const write = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/scenes",
        headers: auth(gm, "while-capturing"), payload: { name: "Elsewhere", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
      expect(write.statusCode).toBe(200);
      const live = await answer(gm);
      expect(live.statusCode, live.body.slice(0, 150)).toBe(200);
      const result = await call;
      expect(JSON.parse(result.json().result.content[0].text)).toMatchObject({ status: "captured", sceneId });
      expect(store.state.idempotencyRecords.some(row => row.key.endsWith("-capture"))).toBe(false);
    } finally { ws.terminate(); socket.destroy(); await app.close(); }
  });

  it("separates scene editing, creation and table activation", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const original = store.state.scenes.find(row => row.active)!;
      const prep: Scene = { ...original, id: "side", name: "Side", active: false, permissions: { [player]: ["scene.read", "scene.update"] } };
      store.state.scenes.push(prep);
      const attempt = await app.inject({ method: "PATCH", url: "/api/v1/scenes/side", headers: auth(player, "delegate-activate"),
        payload: { active: true, expectedUpdatedAt: prep.updatedAt } });
      expect(attempt.statusCode, attempt.body.slice(0, 100)).toBe(403);
      expect(attempt.json().message).toContain("scene.activate");
      const grant = createTimestamped("grant", { campaignId, subjectType: "user" as const, subjectId: player, permissions: ["scene.create" as const] });
      store.state.permissionGrants.push(grant);
      const create = (active: boolean) => app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/scenes",
        headers: auth(player, "new-scene-" + active), payload: { name: "New", active, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
      expect((await create(true)).statusCode).toBe(403);
      expect((await create(false)).statusCode).toBe(200);
      expect(store.state.scenes.filter(row => row.active)).toEqual([original]);
    } finally { await app.close(); }
  });

  it("checks implicit proposal activation for first maps and replacements in batch order", () => {
    const { state } = new MemoryStateStore();
    const scene = state.scenes.find(row => row.active && row.campaignId === campaignId)!;
    const empty = { scenes: [] };
    const existing = { scenes: [scene] };
    const create = { entity: "scene", action: "create", data: { id: "prep", active: false } } as const;
    const remove = { entity: "scene", action: "delete", id: scene.id, data: {} } as const;
    expect(missingProposalChangePermission([create], ["scene.create"], empty, campaignId)).toBe("scene.activate");
    expect(missingProposalChangePermission([create], ["scene.create"], existing, campaignId)).toBeUndefined();
    for (const changes of [[create, remove], [remove, create]]) {
      expect(missingProposalChangePermission(changes, ["scene.create", "scene.delete"], existing, campaignId)).toBe("scene.activate");
      expect(missingProposalChangePermission(changes, ["scene.create", "scene.delete", "scene.activate"], existing, campaignId)).toBeUndefined();
    }
  });

  it("rejects mutating MCP tools on archived campaigns while keeping reads available", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      store.state.campaigns[0]!.archivedAt = new Date().toISOString();
      const call = (name: string, args: object = {}) => app.inject({ method: "POST", url: mcp, headers: auth(gm, "archived-" + name),
        payload: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { campaignId, name, arguments: args } } });
      const denied = await call("send_chat_message", { body: "Change" });
      expect(denied.statusCode, denied.body).toBe(409);
      expect(denied.json().code).toBe("campaign_read_only");
      const read = await call("read_campaign");
      expect(read.statusCode).toBe(200);
      expect(read.json().result.isError).toBe(false);
    } finally { await app.close(); }
  });
});

it("sends the next public change across a GM-only chat without a private payload", async () => {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  await app.ready();
  const socket = new Socket();
  const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
  const events: EngineEvent[] = [];
  ws.on("message", (raw: unknown) => events.push(JSON.parse(String(raw))));
  try {
    const previous = store.state.campaigns.find((row) => row.id === campaignId)!.eventSequence ?? 0;
    for (const visibility of ["gm_only", "public"]) {
      const posted = await app.inject({
        method: "POST", url: "/api/v1/chat/messages", headers: auth(gm, "realtime-" + visibility),
        payload: { campaignId, visibility, body: visibility === "gm_only" ? "A secret" : "Your turn" },
      });
      expect(posted.statusCode, posted.body.slice(0, 140)).toBeLessThan(300);
    }
    await vi.waitFor(() => expect(events.some(e => e.type === "chat.message.created")).toBe(true));
    expect(events.filter(e => e.sequence !== undefined)).toEqual([
      expect.objectContaining({ sequence: previous + 2, filteredFrom: previous + 1 }),
    ]);
    expect(JSON.stringify(events)).not.toContain("A secret");
  } finally { ws.terminate(); socket.destroy(); await app.close(); }
});
