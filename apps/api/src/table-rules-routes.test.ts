import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import {
  createTimestamped, makeArchive, seedState, type EngineEvent, type TableRuleAction, type TableRuleDraft,
  type TableRules, type TableRuleTrigger, type TableTools,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { archiveWithRegeneratedIds } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const sceneId = "scn_vault_entry";
const scenePath = "/api/v1/scenes/" + sceneId;
const base = "/api/v1/campaigns/" + campaignId;
const path = base + "/table-rules";
const tools = base + "/table-tools";
const hidden = "The rat king waits in the rafters";
const shared = "A bell rings beneath your feet.";
const area = { kind: "area", sceneId, tileId: "floor" } as const;
const door = { kind: "door", sceneId, wallId: "vault_door" } as const;
const draft = (trigger: TableRuleTrigger, options: Partial<TableRuleDraft> = {}): TableRuleDraft => ({
  name: "Secret ambush", trigger, mode: "review", repeat: false, effects: { notice: hidden, narration: shared }, ...options,
});

class RuleStore extends MemoryStateStore {
  fail = false;
  override flush() {
    if (this.fail) { this.fail = false; throw new Error("simulate storage loss"); }
    super.flush();
  }
}

async function harness() {
  const state = seedState();
  const scene = state.scenes[0]!;
  scene.walls = [{ id: door.wallId, x1: 700, y1: 200, x2: 700, y2: 300, blocksVision: true, kind: "door", open: false }];
  scene.foregroundTiles = [{ id: "floor", kind: "cue", x: 365, y: 320, width: 110, height: 110,
    shape: "ellipse", label: "Trapdoor", entryText: "Watch the pressure plate", audience: "gm" }];
  state.tableClocks.push(...["alarm", "storm"].map((id) => createTimestamped("clock", {
    id, campaignId, color: "gold" as const, label: id.toUpperCase(), segments: 4, filled: 3,
  })));
  const store = new RuleStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  const get = (userId = gm, url = path) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
  const post = (payload: object, key: string = randomUUID(), userId = gm, url = path, method: "POST" | "PATCH" = "POST") =>
    app.inject({ method, url, headers: { "x-user-id": userId, "idempotency-key": key }, payload });
  const current = async () => {
    const result = await get();
    expect(result.statusCode, result.body.slice(0, 400)).toBe(200);
    return result.json<TableRules>();
  };
  const payload = (action: TableRuleAction) => ({
    ...action, expectedUpdatedAt: store.state.tableRules[0]?.updatedAt ?? null, expectedUserId: gm,
  });
  const act = async (action: TableRuleAction) => {
    const result = await post(payload(action));
    expect(result.statusCode, result.body.slice(0, 400)).toBe(200);
    return result.json<TableRules>();
  };
  const arm = async (rule: TableRuleDraft) => {
    const board = await act({ action: "create", rule });
    const row = board.rules[0]!;
    expect(row.armed).toBe(false);
    expect(row.preview.problem).toBeUndefined();
    return (await act({ action: "arm", id: row.id, previewKey: row.preview.key })).rules[0]!;
  };
  const clock = (id: string, filled: number) => post({
    action: "clock.set", id, filled, expectedUpdatedAt: store.state.tableClocks.find((item) => item.id === id)!.updatedAt,
  }, randomUUID(), gm, tools);
  const move = (x: number, batch = false) => {
    const token = store.state.tokens[0]!;
    const change = { x, y: token.y, expectedUpdatedAt: token.updatedAt };
    return batch ? post({ expectedSceneUpdatedAt: store.state.scenes[0]!.updatedAt, changes: [{ tokenId: token.id, ...change }] },
      randomUUID(), player, scenePath + "/tokens/move")
      : post(change, randomUUID(), player, "/api/v1/tokens/" + token.id, "PATCH");
  };
  const toggle = (open: boolean) => post({ open, expectedUpdatedAt: store.state.scenes[0]!.updatedAt },
    randomUUID(), gm, scenePath + "/walls/" + door.wallId, "PATCH");
  const listen = async (userId: string) => {
    await app.ready();
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + userId, wsUpgradeContext(socket));
    const events: EngineEvent[] = [];
    ws.on("message", (raw: unknown) => events.push(JSON.parse(String(raw))));
    return { events, close: () => { ws.terminate(); socket.destroy(); } };
  };
  return { app, store, get, post, current, payload, act, arm, move, clock, toggle, listen };
}

describe("GM table rules", () => {
  it("protects the private desk, requires an exact human account and validates a small literal vocabulary", async () => {
    const { app, get, post, payload, current } = await harness();
    try {
      const create = payload({ action: "create", rule: draft(area) });
      expect((await get(player)).statusCode).toBe(403);
      expect((await post(create, randomUUID(), player)).statusCode).toBe(403);
      expect((await post({ ...create, expectedUserId: player })).statusCode).toBe(403);
      expect((await post(create, "short")).statusCode).toBe(400);
      expect((await post({ ...create, expectedUpdatedAt: undefined })).statusCode).toBe(400);
      for (const invalid of [
        { name: " " }, { trigger: { kind: "script" } }, { mode: "automatic", trigger: { kind: "manual" } },
        { effects: {} }, { effects: { narration: " /gm secret" } }, { effects: { sound: "https://site.invalid/" } },
        { effects: { notice: hidden, script: "ignored" } }, { trigger: { kind: "clock", clockId: "storm" }, effects: { clockId: "storm" } },
      ]) expect((await post({ ...create, rule: { ...draft(area), ...invalid } })).statusCode).toBe(400);
      expect(await current()).toMatchObject({ updatedAt: null, rules: [], pending: [], history: [] });
      const first = await post(create, "create-key");
      expect(first.statusCode, first.body).toBe(200);
      const replay = await post(create, "create-key");
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toEqual(first.json());
      expect((await post({ ...create, rule: draft(door) }, "create-key")).statusCode).toBe(409);
      expect((await post(create, "other-key")).statusCode).toBe(409);
      expect((await get(player, base + "/snapshot")).body).not.toContain("tableRules");
    } finally { await app.close(); }
  });

  it("binds activation to the reviewed geometry and prevents stale review or duplicate execution after a move", async () => {
    const { app, store, post, act, current, move, payload, listen, get } = await harness();
    const spectator = await listen(player);
    try {
      const page = await act({ action: "create", rule: draft(area, {
        effects: { notice: hidden, narration: shared, sound: "bell", clockId: "alarm" },
      }) });
      const { id, preview } = page.rules[0]!;
      expect(preview.shared).toHaveLength(3);
      expect(preview.when).toContain("Trapdoor");
      expect(JSON.stringify(preview)).not.toContain(hidden);
      store.state.scenes[0]!.foregroundTiles![0]!.width += 20;
      expect((await post(payload({ action: "arm", id, previewKey: preview.key }))).statusCode).toBe(409);
      await act({ action: "arm", id, previewKey: (await current()).rules[0]!.preview.key });
      const entered = await move(400, true);
      expect(entered.statusCode, entered.body).toBe(200);
      const pending = (await current()).pending;
      expect(pending).toHaveLength(1);
      expect(pending[0]?.reason).toContain("Trapdoor");
      expect(store.state.chat.some((message) => message.body === shared)).toBe(false);
      expect((await move(420)).statusCode).toBe(200);
      expect((await current()).pending).toEqual(pending);
      expect((await move(300)).statusCode).toBe(200);
      expect((await post(payload({ action: "approve", promptId: pending[0]!.id }))).statusCode).toBe(409);
      expect((await current()).pending[0]!.problem).toBeTruthy();
      await act({ action: "dismiss", promptId: pending[0]!.id });
      await move(400);
      const decision = payload({ action: "approve", promptId: (await current()).pending[0]!.id });
      const [one, two] = await Promise.all([post(decision, "approve-once"), post(decision, "approve-once")]);
      expect(one.statusCode, one.body).toBe(200);
      expect(two.json()).toEqual(one.json());
      const board = one.json<TableRules>();
      expect(board.rules[0]?.armed).toBe(false);
      expect(board.pending).toHaveLength(0);
      expect(board.history.map((row) => row.status)).toEqual(["ran", "dismissed"]);
      expect(board.history[0]?.notice).toBe(hidden);
      expect(store.state.audioTracks.filter((row) => row.playing && row.kind === "sfx")).toHaveLength(1);
      expect(store.state.tableClocks[0]?.filled).toBe(4);
      expect(store.state.chat.filter((message) => message.body === shared)).toHaveLength(1);
      await new Promise((resolve) => setImmediate(resolve));
      expect(spectator.events.some((event) => event.type === "tableRules.updated")).toBe(false);
      expect(JSON.stringify(spectator.events)).not.toContain(hidden);
      const view = await get(player, base + "/snapshot");
      expect(view.body).toContain(shared);
      for (const detail of [hidden, "Secret ambush", "Trapdoor", "rule_prompt", "previewKey"]) expect(view.body).not.toContain(detail);
    } finally { spectator.close(); await app.close(); }
  });

  it("runs on a real clock edge, returns the complete update, stops cascades and honors both pause switches", async () => {
    const { app, store, post, current, act, arm, clock } = await harness();
    try {
      await arm(draft({ kind: "clock", clockId: "storm" }, { mode: "automatic", effects: { narration: "Would cascade" } }));
      await arm(draft({ kind: "clock", clockId: "alarm" }, { mode: "automatic", repeat: true,
        effects: { narration: shared, clockId: "storm" } }));
      await act({ action: "pause", paused: true });
      expect((await clock("alarm", 4)).statusCode).toBe(200);
      expect((await current()).history).toEqual([]);
      await act({ action: "pause", paused: false });
      const pause = await post({ action: "pause.request" }, "safety-rules", player, tools);
      await clock("alarm", 2);
      await clock("alarm", 4);
      expect((await current()).history).toEqual([]);
      await post({ action: "pause.resolve", expectedUpdatedAt: pause.json().pauseRequestedAt }, "resume-rules", gm, tools);
      await clock("alarm", 2);
      const result = await clock("alarm", 4);
      expect(result.statusCode, result.body).toBe(200);
      expect(result.json<TableTools>().clocks.map((row) => row.filled)).toEqual([4, 4]);
      await clock("alarm", 4);
      expect((await current()).history).toHaveLength(1);
      expect(store.state.chat.filter((row) => row.body === shared)).toHaveLength(1);
      expect(store.state.chat.some((row) => row.body === "Would cascade")).toBe(false);
      await clock("alarm", 3);
      await clock("alarm", 4);
      expect((await current()).history[0]).toMatchObject({ status: "blocked", detail: expect.stringContaining("full") });
      expect(store.state.chat.filter((row) => row.body === shared)).toHaveLength(1);
      expect((await current()).rules[0]?.armed).toBe(false);
    } finally { await app.close(); }
  });

  it("fires once for a player opening and a GM approval, never on a request or retry", async () => {
    const { app, store, arm, current, post } = await harness();
    try {
      const floor = () => store.state.scenes[0]!;
      const token = store.state.tokens[0]!;
      Object.assign(token, { x: 650, y: 225, width: 50, height: 50 });
      floor().fog = [];
      floor().walls[0]!.playerAccess = "operate";
      await arm(draft(door, { mode: "automatic", repeat: true }));
      const write = (data: object, user: string, key: string = randomUUID()) =>
        post(data, key, user, scenePath + "/walls/" + door.wallId, "PATCH");
      const use = (action: "use" | "ask") => ({ expectedUpdatedAt: floor().updatedAt,
        interaction: { action, open: true, tokenId: token.id, expectedTokenUpdatedAt: token.updatedAt } });
      const command = use("use");
      const first = await write(command, player, "player-opens");
      expect(first.statusCode, first.body.slice(0, 300)).toBe(200);
      expect((await write(command, player, "player-opens")).headers["idempotency-replayed"]).toBe("true");
      expect((await current()).history).toHaveLength(1);
      expect((await write({ open: false, playerAccess: "ask", expectedUpdatedAt: floor().updatedAt }, gm)).statusCode).toBe(200);
      expect((await write(use("ask"), player)).statusCode).toBe(200);
      expect((await current()).history).toHaveLength(1);
      const approval = { expectedUpdatedAt: floor().updatedAt, interaction: { action: "approve", requestId: store.state.doorRequests[0]!.id } };
      store.fail = true;
      expect((await write(approval, gm)).statusCode).toBe(500);
      expect(floor().walls[0]!.open).toBe(false);
      expect(store.state.doorRequests).toHaveLength(1);
      expect((await current()).history).toHaveLength(1);
      expect((await write(approval, gm)).statusCode).toBe(200);
      expect((await current()).history).toHaveLength(2);
      expect(store.state.chat.filter((row) => row.body === shared)).toHaveLength(2);
    } finally { await app.close(); }
  });

  it("fires only on door opening and rolls back the action and source together on a failed flush", async () => {
    const { app, store, arm, current, toggle } = await harness();
    try {
      await arm(draft(door, { mode: "automatic", repeat: true }));
      store.fail = true;
      expect((await toggle(true)).statusCode).toBe(500);
      expect(store.state.scenes[0]?.walls[0]?.open).toBe(false);
      expect(store.state.chat.some((row) => row.body === shared)).toBe(false);
      expect((await current()).history).toHaveLength(0);
      const opened = await toggle(true);
      expect(opened.statusCode, opened.body.slice(0, 300)).toBe(200);
      expect((await current()).history).toHaveLength(1);
      await toggle(false);
      expect((await current()).history).toHaveLength(1);
      await toggle(true);
      expect((await current()).history).toHaveLength(2);
      expect(store.state.chat.filter((row) => row.body === shared)).toHaveLength(2);
    } finally { await app.close(); }
  });

  it("reacts to activation and combat, retires pending work on edits and honors the original GM's loss of authority", async () => {
    const { app, store, arm, current, act, post, move } = await harness();
    try {
      const other = { ...store.state.scenes[0]!, id: "other", name: "Lower vault", active: false };
      store.state.scenes.push(other);
      const saved = await arm(draft({ kind: "scene", sceneId: other.id }));
      const activate = await post({ active: true, expectedUpdatedAt: other.updatedAt }, "activate-scene", gm,
        "/api/v1/scenes/" + other.id, "PATCH");
      expect(activate.statusCode, activate.body.slice(0, 300)).toBe(200);
      expect((await current()).pending[0]?.reason).toContain("Lower vault");
      const changed = await act({ action: "edit", id: saved.id, rule: draft({ kind: "round", round: 1 }) });
      expect(changed.pending).toHaveLength(0);
      expect(changed.rules[0]?.armed).toBe(false);
      await act({ action: "arm", id: saved.id, previewKey: changed.rules[0]!.preview.key });
      const started = await post({ combatants: [], expectedUpdatedAt: store.state.campaigns[0]!.updatedAt }, "start-round", gm, base + "/combats");
      expect(started.statusCode, started.body.slice(0, 200)).toBe(200);
      expect((await current()).pending[0]?.reason).toContain("Round 1");
      await act({ action: "delete", id: saved.id });
      expect((await current()).pending).toHaveLength(0);
      store.state.scenes[0]!.active = true;
      store.state.scenes[1]!.active = false;
      await arm(draft(area, { mode: "automatic" }));
      store.state.members.find((row) => row.userId === gm)!.role = "player";
      expect((await move(400)).statusCode).toBe(200);
      expect(store.state.tableRules[0]?.rules[0]?.authorization).toBeUndefined();
      expect(store.state.tableRules[0]?.history[0]?.status).toBe("blocked");
      expect(store.state.chat.some((row) => row.body === shared)).toBe(false);
    } finally { await app.close(); }
  });

  it("enforces GM visibility on selected, streamed and duplicate archives while allowing unprotected legacy copies", async () => {
    const { app, store, get, post, act } = await harness();
    try {
      const { state } = store;
      const member = state.members.find((row) => row.userId === player)!;
      const grant = createTimestamped("grant", {
        campaignId, subjectId: player, subjectType: "user" as const,
        permissions: ["campaign.update", "scene.update", "combat.manage"] as typeof state.permissionGrants[number]["permissions"],
      });
      state.permissionGrants.push(grant);
      const duplicate = () => post({ name: "Player copy", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
        randomUUID(), player, base + "/duplicate");
      member.role = "assistant_gm";
      // Delegated campaign access alone cannot reveal the GM foreground or its activity.
      expect((await get(player)).statusCode).toBe(403);
      member.role = "player";
      grant.permissions.push("token.reveal");
      expect((await get(player)).statusCode).toBe(403);
      expect((await duplicate()).statusCode).toBe(403); // Private journal, no rules.
      store.state.journals[0]!.visibility = "public";
      const copy = await duplicate();
      expect(copy.statusCode, copy.body.slice(0, 300)).toBe(201);
      const row = (await act({ action: "create", rule: draft({ kind: "manual" }) })).rules[0]!;
      for (const suffix of ["/export", "/export/stream"]) {
        const response = await get(player, base + suffix + "?scope=selected_collections&collections=tableRules");
        expect(response.statusCode).toBe(403);
        expect(response.body).not.toContain(hidden);
      }
      expect((await duplicate()).statusCode).toBe(403);
      expect((await get(player, base + "/export?scope=selected_collections&collections=tableClocks")).statusCode).toBe(200);
      await act({ action: "delete", id: row.id });
      expect((await duplicate()).statusCode).toBe(201);
    } finally { await app.close(); }
  });

  it("exports only disabled definitions and remaps references without rewriting literal text on duplication", async () => {
    const { app, store, post, arm, act, get } = await harness();
    try {
      const run = await arm(draft({ kind: "manual" }, { effects: { notice: hidden, narration: shared } }));
      await act({ action: "run", id: run.id, previewKey: run.preview.key });
      await arm(draft(area, { mode: "automatic", effects: { narration: campaignId, clockId: "alarm" } }));
      const archive = makeArchive(store.state, campaignId);
      expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1024 * 1024 })).toMatchObject({ ok: true });
      const board = archive.data.tableRules[0]!;
      expect(board).toMatchObject({ paused: true, history: [], pending: [], receipts: [] });
      expect(JSON.stringify(board)).not.toMatch(/authorization|previewKey|userId|usr_demo_gm/);
      const selected = await get(gm, base + "/export?scope=selected_collections&collections=tableRules");
      expect(selected.statusCode, selected.body.slice(0, 300)).toBe(200);
      expect(selected.json().data.tableRules).toEqual([board]);
      const copy = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo" });
      expect(copy.data.tableRules[0]?.rules[0]).toMatchObject({
        trigger: { sceneId: copy.data.scenes[0]!.id, tileId: "floor" },
        effects: { narration: campaignId, clockId: copy.data.tableClocks[0]!.id },
      });
      const copied = await post({ name: "Fresh start", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
        "duplicate-rules", gm, base + "/duplicate");
      expect(copied.statusCode, copied.body.slice(0, 300)).toBe(201);
      const duplicate = await get(gm, "/api/v1/campaigns/" + copied.json().campaign.id + "/table-rules");
      expect(duplicate.json()).toMatchObject({ paused: true, rules: [{ armed: false }, { armed: false }], history: [], pending: [] });
      board.rules[0]!.authorization = store.state.tableRules[0]!.rules[0]!.authorization;
      expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1024 * 1024 })).toMatchObject({ ok: false });
    } finally { await app.close(); }
  });
});
