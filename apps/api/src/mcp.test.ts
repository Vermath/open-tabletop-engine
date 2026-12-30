import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTimestamped } from "@open-tabletop/core";
import { buildApp } from "./app.js";
import { fighter } from "./fixtures/guided-character.js";
import { campaignActions } from "./mcp-actions.js";
import { workspaceTools } from "./mcp-workspace.js";
import { actionInputs, actions, shortcuts, workspaceActions } from "./mcp-catalog.js";
import { createUserSession } from "./request-access.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const mcp = "/api/v1/mcp";
const grants = "/api/v1/auth/mcp-grants";
const bearer = (token: string) => ({ authorization: "Bearer " + token });

async function connect(store: StateStore = new MemoryStateStore(), user = player, uploadDir?: string) {
  const app = await buildApp({ store, uploadDir, aiProvider: {
    id: "test", label: "Delegated test provider",
    async *stream() { yield { type: "message.completed" as const, content: "A bell rings." }; },
  } });
  const { token, session } = createUserSession(store, user);
  store.save();
  store.flush?.();
  const issue = await app.inject({
    method: "POST", url: grants, headers: { ...bearer(token), "idempotency-key": "no-grant-replays" },
    payload: { name: "Session helper", lifetimeHours: 1, expectedSessionId: session.id },
  });
  expect(issue.statusCode, issue.body).toBe(201);
  const { grant, token: agent } = issue.json();
  let id = 0;
  function rpc(method: string, params: object = {}, headers: Record<string, string> = bearer(agent)) {
    return app.inject({ method: "POST", url: mcp, headers, payload: { jsonrpc: "2.0", id: ++id, method, params } });
  }
  async function call(name: string, args: object = {}) {
    const response = await rpc("tools/call", { name, arguments: { campaignId, ...args } });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    return response.json().result;
  }
  return { app, store, token, session, agent, grant, rpc, call };
}

describe("MCP delegation", () => {
  it("lets a delegated GM stock a shop and a player haggle and check out under the same per-visit limit", async () => {
    const store = new MemoryStateStore();
    const host = await connect(store, gm);
    const root = "postCampaignsCampaignIdDndMerchants";
    const shop = { open: true, dc: 1, discountPercent: 10, bonusPerPoint: 3, maxDiscountPercent: 28, allowSales: false };
    const create = { action: root, idempotencyKey: "harbor-shop",
      body: { name: "Field supplies", shop, expectedCampaignUpdatedAt: store.state.campaigns.find(c => c.id === campaignId)!.updatedAt,
        catalog: [{ compendiumEntryId: "rope", availableQuantity: 2 }] } };
    try {
      expect(await host.call("execute_action", create)).toMatchObject({ isError: false, structuredContent: { data: {
        merchant: { data: { dnd5eMerchant: { shop } } },
      } } });
    } finally { await host.app.close(); }
    const seat = await connect(store, player);
    try {
      expect((await seat.call("execute_action", { ...create, idempotencyKey: "rogue-shop" })).isError).toBe(true);
      const actorId = "act_valen";
      const inventory = await seat.call("query_table", { action: "getCampaignsCampaignIdDndInventory", query: { actorId } });
      const { merchants, actor } = inventory.structuredContent.data;
      expect(merchants[0].data.dnd5eMerchant.shop).not.toHaveProperty("dc");
      expect(merchants[0].data.dnd5eMerchant.shop).not.toHaveProperty("bonusPerPoint");
      expect(merchants[0].data.dnd5eMerchant.shop.maxDiscountPercent).toBe(28);
      const path = { merchantId: merchants[0].id };
      const body = { actorId, expectedActorUpdatedAt: actor.updatedAt, expectedMerchantUpdatedAt: merchants[0].updatedAt };
      const attempt = { action: root + "MerchantIdHaggle", path, body, idempotencyKey: "field-attempt" };
      const result = await seat.call("execute_action", attempt);
      expect(result.isError).toBe(false);
      const earned = Math.min(28, 10 + (result.structuredContent.data.roll.total - 1) * 3);
      expect(result.structuredContent.data.offer.discountPercent).toBe(earned);
      const next = { ...body, expectedMerchantUpdatedAt: result.structuredContent.data.merchant.updatedAt };
      expect((await seat.call("execute_action", { ...attempt, body: next, idempotencyKey: "try-again" })).isError).toBe(true);
      const order = { action: root + "MerchantIdCheckout", path, idempotencyKey: "shop-basket",
        body: { ...next, lines: [{ catalogEntryId: "rope", quantity: 2 }] } };
      expect(await seat.call("execute_action", order)).toMatchObject({ isError: false, structuredContent: { data: {
        totalCopper: 2 * (100 - earned), discountPercent: earned, items: [{ name: "Rope", actorId }],
      } } });
    } finally { await seat.app.close(); }
  });

  it("routes audio through normal asset uploads, with replay, scanner, storage and private soundboard access", async () => {
    const uploadDir = mkdtempSync(join(tmpdir(), "otte-mcp-audio-"));
    const store = new MemoryStateStore();
    const { app, token, call } = await connect(store, gm, uploadDir);
    const action = "postCampaignsCampaignIdAssetsUpload";
    // An ID3v2 header followed by silent MPEG-1 Layer III frames.
    const frame = Buffer.alloc(417);
    frame.writeUInt32BE(0xfffb9000);
    const bytes = Buffer.concat([Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]), ...Array<Buffer>(1600).fill(frame)]);
    const body = { name: "Ferry · Matinée.mp3", mimeType: "audio/mpeg", base64: bytes.toString("base64") };
    const upload = { body, idempotencyKey: "ferry-ambience" };
    try {
      const description = await call("describe_action", { action });
      expect(description.structuredContent.inputSchema.properties).not.toHaveProperty("query");
      expect(description.structuredContent.permission).toBe("scene.create");
      const first = await call("execute_action", { action, ...upload });
      expect(first).toMatchObject({ isError: false, structuredContent: { status: 200, data: { asset: {
        campaignId, name: body.name, mimeType: body.mimeType, sizeBytes: bytes.length, folder: "audio", tags: ["audio"], security: { status: "clean" },
      } } } });
      const { asset } = first.structuredContent.data;
      const source = await app.inject({ url: asset.url, headers: bearer(token) });
      expect(source.statusCode).toBe(200);
      expect(source.rawPayload.equals(bytes)).toBe(true);
      const repeat = await call("upload_audio_asset", upload);
      expect(repeat).toMatchObject({ isError: false, structuredContent: { replayed: true, data: { asset: { id: asset.id } } } });
      const changed = { ...body, base64: frame.toString("base64") };
      expect(await call("upload_audio_asset", { ...upload, body: changed })).toMatchObject({ isError: true, structuredContent: { status: 409 } });
      const blocked = { ...body, base64: Buffer.concat([frame, Buffer.from("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")]).toString("base64") };
      expect(await call("upload_audio_asset", { body: blocked, idempotencyKey: "scan" })).toMatchObject({
        isError: true, structuredContent: { status: 422, data: { error: "asset_security_blocked" } },
      });
      const track = await call("execute_action", { action: "postCampaignsCampaignIdAudio", idempotencyKey: "add-track",
        body: { name: "Matinée", url: asset.url, loop: true, kind: "ambient" } });
      expect(track).toMatchObject({ isError: false, structuredContent: { data: { url: asset.url, playing: false } } });
      const guest = createUserSession(store, player);
      expect((await app.inject({ url: asset.url, headers: bearer(guest.token) })).statusCode).toBe(404);
      expect(JSON.stringify(store.state.auditLogs)).not.toContain(body.base64.slice(0, 48));
    } finally {
      await app.close();
      rmSync(uploadDir, { recursive: true, force: true });
    }
  });

  it("rejects audio uploads outside the scoped schema or without scene creation rights", async () => {
    const store = new MemoryStateStore();
    const action = "postCampaignsCampaignIdAssetsUpload";
    const count = store.state.assets.length;
    const sound = Buffer.alloc(44);
    sound.write("RIFF");
    sound.write("WAVE", 8);
    const body = { mimeType: "audio/wav", base64: sound.toString("base64"), name: "test.wav" };
    const upload = { body, idempotencyKey: "audio-check" };
    const guest = await connect(store, player);
    try {
      expect((await guest.call("describe_action", { action })).isError).toBe(true);
      expect((await guest.call("upload_audio_asset", upload)).isError).toBe(true);
      expect((await guest.call("execute_action", { ...upload, action })).isError).toBe(true);
    } finally { await guest.app.close(); }
    const gmSeat = await connect(store, gm);
    try {
      const malformed = [
        { name: "other.mp3" }, { name: "r\ns.wav" }, { name: "../a.wav" }, { mimeType: "image/png" },
        { base64: "bad!" }, { base64: "a".repeat(983044) }, { base64: "UklGRg==" },
        { url: "https://example.test/file.wav" }, { campaignId: "other" }, { headers: { authorization: "unknown" } },
      ];
      for (const data of malformed) {
        expect(await gmSeat.call("upload_audio_asset", { ...upload, body: { ...body, ...data } }))
          .toMatchObject({ isError: true, structuredContent: { error: "invalid_tool_input" } });
      }
      expect((await gmSeat.call("upload_audio_asset", { body })).isError).toBe(true);
      expect((await gmSeat.call("execute_action", { ...upload, action, query: { setAsBackground: "true", sceneId: "scn_vault_entry" } })).isError).toBe(true);
      expect(store.state.assets).toHaveLength(count);
    } finally { await gmSeat.app.close(); }
  });

  it("lets a GM enable direct creation and only the delegated player make their own sheet", async () => {
    const store = new MemoryStateStore();
    const campaign = store.state.campaigns.find(c => c.id === campaignId)!;
    campaign.defaultSystemId = "dnd-5e-srd";
    for (const actor of store.state.actors.filter(a => a.ownerUserId === player)) actor.ownerUserId = gm;
    const host = await connect(store, gm);
    const playerCreation = { startingLevel: 3, useOfferedPositions: false };
    const setPolicy = { action: "patchCampaignsCampaignIdDndCharacterReviewPolicy", idempotencyKey: "creation-policy",
      body: { mode: "optional", expectedCampaignUpdatedAt: campaign.updatedAt, playerCreation } };
    try {
      const enabled = await host.call("execute_action", setPolicy);
      expect(enabled).toMatchObject({ isError: false, structuredContent: { data: { policy: { playerCreation } } } });
    } finally { await host.app.close(); }
    const seat = await connect(store, player);
    try {
      expect((await seat.call("execute_action", { ...setPolicy, idempotencyKey: "deny-player" })).isError).toBe(true);
      const member = store.state.members.find(m => m.campaignId === campaignId && m.userId === player)!;
      const policy = store.state.campaigns.find(c => c.id === campaignId)!.characterReviewPolicy!;
      const binding = { memberId: member.id, memberUpdatedAt: member.updatedAt, policyUpdatedAt: policy.updatedAt };
      const create = (ownerUserId: string) => seat.call("execute_action", {
        action: "postCampaignsCampaignIdSystemsSystemIdCharacters", path: { systemId: "dnd-5e-srd" },
        body: { ...fighter, ownerUserId, playerCreation: binding }, idempotencyKey: "make-" + ownerUserId,
      });
      expect((await create(gm)).isError).toBe(true);
      expect(await create(player)).toMatchObject({ isError: false, structuredContent: {
        data: { actor: { ownerUserId: player, data: { xp: 900 } } },
      } });
    } finally { await seat.app.close(); }
  });

  it("does not accept an agent credential as a REST session, or disclose it in grant lists, snapshots or receipts", async () => {
    const { app, store, token, agent, grant, rpc, session } = await connect();
    expect(agent).toMatch(/^otm_/);
    expect(JSON.stringify(store.state)).not.toContain(agent);
    for (const url of [grants, "/api/v1/auth/session", "/api/v1/campaigns/" + campaignId]) {
      expect((await app.inject({ url, headers: bearer(agent) })).statusCode).toBe(401);
    }
    const list = await app.inject({ url: grants, headers: bearer(token) });
    expect(list.json()).toEqual([grant]);
    expect(list.body).not.toContain("tokenHash");
    expect((await rpc("tools/list", {}, { "x-session-token": agent })).statusCode).toBe(401);
    const other = createUserSession(store, gm);
    const revoke = (secret: string) => app.inject({ method: "DELETE", url: grants + "/" + grant.id, headers: bearer(secret) });
    expect((await revoke(other.token)).statusCode).toBe(404);
    expect((await revoke(agent)).statusCode).toBe(401);
    expect((await rpc("tools/list")).statusCode).toBe(200);
    expect((await revoke(token)).statusCode).toBe(200);
    expect((await rpc("tools/list")).statusCode).toBe(401);
    expect((await rpc("tools/list", {}, bearer(token))).statusCode).toBe(200);
    expect(session.mcpGrants).toEqual([]);
    expect(store.state.auditLogs.map(row => row.action)).toEqual(expect.arrayContaining(["mcp.granted", "mcp.revoked"]));
    await app.close();
  });

  it("rejects stale workspace consent and never replays a formerly visible record", async () => {
    const { app, store, token, session, rpc, agent } = await connect();
    const issue = await app.inject({ method: "POST", url: grants, headers: bearer(token),
      payload: { name: "Wrong workspace", lifetimeHours: 1, expectedSessionId: session.id, expectedOrganizationId: "other" } });
    expect(issue.statusCode).toBe(409);
    expect(session.mcpGrants).toHaveLength(1);
    const stale = await rpc("tools/list", { campaignId, _meta: { "otte/sessionId": session.id, "otte/organizationId": "other" } }, bearer(token));
    expect(stale.statusCode).toBe(403);
    const visible = store.state.tokens.find(row => row.id === "tok_valen")!;
    const read = () => app.inject({ method: "POST", url: mcp, headers: { ...bearer(agent), "idempotency-key": "read-again" },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_token", campaignId, arguments: { tokenId: visible.id } } } });
    expect((await read()).json().result.structuredContent.tokens[0].id).toBe(visible.id);
    visible.hidden = true;
    visible.actorId = undefined;
    expect((await read()).json().result.isError).toBe(true);
    await app.close();
  });

  it("binds grants to the originating live session, account and workspace", async () => {
    const { app, store, session, rpc } = await connect();
    const account = store.state.users.find(row => row.id === player)!;
    account.disabledAt = new Date().toISOString();
    expect((await rpc("tools/list")).statusCode).toBe(401);
    delete account.disabledAt;
    const grant = session.mcpGrants![0]!;
    const original = grant.expiresAt;
    grant.expiresAt = new Date(0).toISOString();
    expect((await rpc("tools/list")).statusCode).toBe(401);
    grant.expiresAt = original;
    grant.organizationId = "different";
    expect((await rpc("tools/list")).statusCode).toBe(401);
    store.state.sessions = [];
    expect((await rpc("tools/list")).statusCode).toBe(401);
    await app.close();
  });

  it("handles standard discovery, prompts, resource templates and invalid envelopes without executing notifications", async () => {
    const { app, rpc, store, call, agent } = await connect();
    const init = await rpc("initialize", { protocolVersion: "2025-06-18" }, {});
    expect(init.json().result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {}, prompts: {} } });
    expect((await rpc("ping", {}, {})).json().result).toEqual({});
    expect((await app.inject({ url: mcp })).statusCode).toBe(405);
    expect((await rpc("tools/list", {}, { ...bearer(agent), origin: "https://unknown.invalid" })).statusCode).toBe(403);
    expect((await rpc("tools/list", {}, { ...bearer(agent), "mcp-protocol-version": "bogus" })).statusCode).toBe(400);
    const tools = (await rpc("tools/list")).json().result.tools;
    expect(tools).toContainEqual(expect.objectContaining({ name: "read_campaign", inputSchema: expect.objectContaining({ required: ["campaignId"] }) }));
    expect(tools.map((tool: { name: string }) => tool.name)).not.toContain("create_scene");
    expect((await call("list_campaigns")).structuredContent.campaigns).toContainEqual(expect.objectContaining({ id: campaignId }));
    expect((await call("read_campaign")).isError).toBe(false);
    const resources = (await rpc("resources/list")).json().result.resources;
    expect(resources.length).toBeGreaterThan(1);
    for (const { uri } of resources) expect((await rpc("resources/read", { uri })).json().result.contents[0].uri).toBe(uri);
    expect((await rpc("resources/templates/list")).json().result.resourceTemplates.length).toBeGreaterThan(0);
    const uri = "otte://campaigns/camp_demo/scenes/scn_vault_entry";
    expect((await rpc("resources/read", { uri })).json().result.contents[0].text).toContain("scn_vault_entry");
    expect((await rpc("resources/read", { uri: "otte://campaigns/private/summary" })).json().error.code).toBe(-32002);
    expect((await rpc("prompts/get", { name: "session-recap", arguments: { campaignId } })).json().result.messages[0].role).toBe("user");
    const count = store.state.chat.length;
    const message = { name: "post_chat_message", arguments: { campaignId, body: { body: "Never" }, idempotencyKey: "test" } };
    for (const payload of [
      { jsonrpc: "2.0", method: "tools/call", params: message },
      { jsonrpc: "1.0", id: 1, method: "tools/call", params: message },
    ]) expect((await app.inject({ method: "POST", url: mcp, payload, headers: bearer(agent) })).json().error.code).toBe(-32600);
    expect((await rpc("tools/call", { ...message, campaignId: "other" })).json().error.code).toBe(-32602);
    expect((await rpc("tools/call", { ...message, _meta: { "otte/sessionId": "stale" } })).statusCode).toBe(403);
    expect(store.state.chat.length).toBe(count);
    await app.close();
  });

  it("executes as the current player even without AI proposal permission and rechecks every write", async () => {
    const { app, call, store, rpc, agent } = await connect();
    const seat = store.state.members.find(row => row.userId === player && row.campaignId === campaignId)!;
    const message = { body: { body: "Hello" }, idempotencyKey: "chat-1" };
    const first = await call("post_chat_message", message);
    expect(first).toMatchObject({ isError: false, structuredContent: { data: { body: "Hello", userId: player } } });
    const second = await call("execute_action", { action: "postChatMessages", ...message });
    expect(second.structuredContent.data.id).toBe(first.structuredContent.data.id);
    expect((await call("make_dice_roll", { body: { formula: "1d20" }, idempotencyKey: "roll" })).structuredContent.data.userId).toBe(player);
    expect((await call("create_scene", { body: { name: "No" }, idempotencyKey: "no" })).isError).toBe(true);
    seat.role = "observer";
    expect((await call("post_chat_message", message)).isError).toBe(true);
    expect((await call("execute_action", { action: "postChatMessages", ...message, idempotencyKey: "chat-2" })).isError).toBe(true);
    expect(store.state.chat.filter(row => row.id === first.structuredContent.data.id)).toHaveLength(1);
    store.state.members = store.state.members.filter(row => row !== seat);
    expect((await rpc("tools/list", { campaignId }, bearer(agent))).statusCode).toBe(403);
    await app.close();
    expect(store.state.auditLogs).toContainEqual(expect.objectContaining({ actorUserId: player, action: "mcp.tool", targetId: "post_chat_message" }));
  });

  it("respects record ownership, map locks and private sheet visibility on the same connection", async () => {
    const { app, store, call } = await connect();
    const token = store.state.tokens.find(row => row.id === "tok_valen")!;
    const actor = store.state.actors.find(row => row.id === token.actorId)!;
    const move = (x: number) => call("update_token", {
      path: { tokenId: token.id }, body: { x, y: token.y, expectedUpdatedAt: token.updatedAt }, idempotencyKey: "step-" + x,
    });
    expect(await move(350)).toMatchObject({ isError: false, structuredContent: { data: { x: 350 } } });
    store.state.tokens.find(row => row.id === token.id)!.locked = true;
    expect((await move(400)).isError).toBe(true);
    const read = () => call("query_table", { action: "getActorsActorId", path: { actorId: actor.id } });
    expect((await read()).structuredContent.data.data).toEqual(actor.data);
    actor.ownerUserId = gm;
    expect((await read()).structuredContent.data).toMatchObject({ data: {}, redacted: true });
    expect((await call("update_actor", { path: { actorId: actor.id }, body: { name: "No", expectedUpdatedAt: actor.updatedAt },
      idempotencyKey: "stolen" })).isError).toBe(true);
    await app.close();
  });

  it("uses the configured provider and the caller's normal AI policy for a delegated thread", async () => {
    const { app, store, call } = await connect(undefined, gm);
    const result = await call("execute_action", {
      action: "postCampaignsCampaignIdAiThreads", idempotencyKey: "narrate",
      body: { prompt: "Narrate the next scene", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
    });
    expect(result).toMatchObject({ isError: false, structuredContent: {
      data: { assistantMessage: "A bell rings.", thread: { userId: gm, approvalMode: "manual" } },
    } });
    expect(store.state.aiThreads).toHaveLength(1);
    await app.close();
  });

  it("supports a player's own vision and checks delegation on the target map", async () => {
    const { app, store, call } = await connect();
    const scene = store.state.scenes.find(row => row.id === "scn_vault_entry")!;
    const other = { ...scene, id: "scn_other", name: "Other room", active: false };
    store.state.scenes.push(other);
    const view = { action: "getScenesSceneIdVision", path: { sceneId: scene.id } };
    expect((await call("query_table", view)).isError).toBe(false);
    expect((await call("query_table", { ...view, query: { previewUserId: gm } })).isError).toBe(true);
    const edit = (map: typeof scene, key: string) => call("execute_action", {
      action: "patchScenesSceneId", path: { sceneId: map.id }, body: { name: "New room", expectedUpdatedAt: map.updatedAt }, idempotencyKey: key,
    });
    expect((await edit(scene, "unavailable")).isError).toBe(true);
    scene.permissions = { [player]: ["scene.read", "scene.update"] };
    expect((await edit(scene, "granted")).isError).toBe(false);
    expect((await edit(other, "wrong-room")).isError).toBe(true);
    expect(other.name).toBe("Other room");
    delete scene.permissions;
    expect((await edit(scene, "revoked")).isError).toBe(true);
    await app.close();
  });

  it("keeps archived campaigns readable and blocks writes until the owner restores them", async () => {
    const { app, store, call } = await connect(undefined, gm);
    const campaign = store.state.campaigns.find(row => row.id === campaignId)!;
    const lifecycle = (action: string) => call("execute_action", {
      action, body: { expectedUpdatedAt: campaign.updatedAt }, idempotencyKey: action,
    });
    expect((await lifecycle("postCampaignsCampaignIdArchive")).isError).toBe(false);
    expect(campaign.archivedAt).toBeTruthy();
    expect((await call("read_campaign")).isError).toBe(false);
    const message = { body: { body: "Ready" }, idempotencyKey: "resume" };
    expect((await call("post_chat_message", message)).isError).toBe(true);
    expect((await lifecycle("postCampaignsCampaignIdRestore")).isError).toBe(false);
    expect((await call("post_chat_message", message)).isError).toBe(false);
    await app.close();
  });

  it("prevents arbitrary routes, method confusion, identity substitution and cross-campaign actions", async () => {
    const { app, call, store } = await connect(undefined, gm);
    const scene = store.state.scenes[0]!;
    store.state.scenes.push({ ...scene, id: "other-map", campaignId: "other", name: "Private map" });
    const hostile = [
      { action: "postMcp" }, { action: "getAdminUsers" }, { action: "postAuthMcpGrants" },
      { action: "getCampaignsCampaignIdMembers", headers: { "x-user-id": player } },
      { action: "getScenesSceneId", path: { sceneId: "../admin/users" } },
      { action: "getScenesSceneId", path: { sceneId: "other-map" } },
      { action: "getChatMessages", query: { campaignId: "other" } },
      { action: "postChatMessages", idempotencyKey: "read", body: { body: "not a read" } },
    ];
    for (const input of hostile) {
      const result = await call("query_table", input);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("Private map");
    }
    expect((await call("post_chat_message", { idempotencyKey: "user", body: { body: "Message", expectedUserId: player } })).isError).toBe(true);
    expect((await call("execute_action", { action: "postChatMessages", body: { campaignId: "other", body: "No" }, idempotencyKey: "other" })).isError).toBe(true);
    await app.close();
  });

  it("uses the durable API writer, stale-write checks and replay ledger, including after restart", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-mcp-"));
    const file = join(root, "table.sqlite");
    const store = new SqliteStateStore(file, { seedDemo: true });
    try {
      const { app, call, agent } = await connect(store, gm);
      const campaign = store.state.campaigns.find(row => row.id === campaignId)!;
      const args = { body: { name: "Crossroads", expectedUpdatedAt: campaign.updatedAt }, idempotencyKey: "scene-1" };
      const first = await call("create_scene", args);
      expect(first, JSON.stringify(first).slice(0, 300)).toMatchObject({ isError: false, structuredContent: { data: { name: "Crossroads" } } });
      const stale = await call("create_scene", { ...args, idempotencyKey: "new-key" });
      expect(stale).toMatchObject({ isError: true, structuredContent: { status: 409, data: { code: "stale_write" } } });
      await app.close();
      store.close();
      const next = new SqliteStateStore(file);
      const reopened = await buildApp({ store: next, releaseStore: () => next.close() });
      const replay = await reopened.inject({ method: "POST", url: mcp, headers: bearer(agent), payload: {
        jsonrpc: "2.0", id: 98, method: "tools/call", params: { name: "create_scene", arguments: { campaignId, ...args } },
      } });
      expect(replay.json()).toMatchObject({ id: 98, result: { isError: false, structuredContent: { replayed: true } } });
      expect(next.state.scenes.filter(row => row.name === "Crossroads")).toHaveLength(1);
      await reopened.close();
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("resolves every allowed operation and all request schema references", () => {
    const names = Object.values(campaignActions).flat();
    expect([...actions.keys()].sort()).toEqual(names.sort());
    for (const [id] of workspaceTools.values()) expect(workspaceActions.has(id), id).toBe(true);
    for (const [id] of shortcuts.values()) expect(actions.has(id), id).toBe(true);
    for (const [id, action] of actions) {
      expect(action.path, id).not.toMatch(/^\/api\/v1\/(admin|auth|scim|mcp|agent)\b/);
      expect(JSON.stringify(actionInputs(action)), id).not.toContain("#/components/schemas/");
    }
  });

  it("makes a campaign in the signed-in workspace even before the caller joins a table", async () => {
    const { app, rpc, store } = await connect();
    store.state.members = store.state.members.filter(member => member.userId !== player);
    const created = await rpc("tools/call", { name: "create_campaign", arguments: {
      body: { name: "Open Sea" }, idempotencyKey: "new-campaign",
    } });
    expect(created.json()).toMatchObject({ result: { isError: false, structuredContent: { data: { name: "Open Sea", ownerUserId: player } } } });
    await app.close();
  });

  it("requires separate consent and live administrative access even if an agent requests elevation", async () => {
    const { app, store, session, token, rpc, agent } = await connect();
    const admin = store.state.users.find(user => user.id === player)!;
    const issue = () => app.inject({ method: "POST", url: grants, headers: bearer(token),
      payload: { name: "Operator", administration: "server", lifetimeHours: 1, expectedSessionId: session.id } });
    expect((await issue()).statusCode).toBe(403);
    admin.serverAdmin = true;
    const check = async (secret: string) => (await rpc("tools/call",
      { name: "admin_users", _meta: { "otte/administration": "server" } }, bearer(secret))).json().result;
    expect((await check(agent)).isError).toBe(true);
    const issued = await issue();
    expect(issued.statusCode).toBe(201);
    const elevated = issued.json().token;
    const result = await check(elevated);
    expect(result.isError).toBe(false);
    expect(JSON.stringify(result)).not.toContain("tokenHash");
    admin.serverAdmin = false;
    expect((await check(elevated)).isError).toBe(true);
    await app.close();
  });

  it("picks up newly granted rights without reconnecting and stops when they expire", async () => {
    const { app, call, store } = await connect();
    const grant = createTimestamped("grant", { subjectType: "user" as const, subjectId: player, campaignId,
      permissions: ["scene.create" as const], expiresAt: new Date(Date.now() + 60_000).toISOString() });
    store.state.permissionGrants.push(grant);
    const args = { idempotencyKey: "map", body: { name: "Quiet Room", active: false, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } };
    const allowed = await call("create_scene", args);
    expect(allowed, JSON.stringify(allowed).slice(0, 450)).toMatchObject({ isError: false });
    grant.expiresAt = new Date(0).toISOString();
    expect((await call("create_scene", args)).isError).toBe(true);
    await app.close();
  });
});
