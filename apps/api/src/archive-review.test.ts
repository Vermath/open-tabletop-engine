import { randomUUID } from "node:crypto";
import { makeArchive, type CampaignArchive, type User } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { campaignIdsForArchiveConflicts, findArchiveConflicts, upsertRecords, upsertUsers } from "./archive-operations.js";
import { CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE } from "./archive-stream.js";
import { MemoryStateStore } from "./store.js";

const route = "/api/v1/import/campaign";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const headers = (userId = gm, key = randomUUID() as string) => ({ "x-user-id": userId, "idempotency-key": key });

describe("reviewed campaign imports", () => {
  it("replaces the first matching row in place and appends new IDs once, in archive order", () => {
    const first = { id: "existing", value: 1 };
    const duplicate = { id: "existing", value: 2 };
    const unchanged = { id: "unchanged", value: 3 };
    const target = [first, duplicate, unchanged];
    const incoming = [
      { id: "new", value: 4 }, { id: first.id, value: 5 }, { id: "another", value: 6 },
      { id: "new", value: 7 }, { id: first.id, value: 8 },
    ];
    expect(upsertRecords(target, incoming)).toBe(incoming.length);
    expect(target).toEqual([incoming[4], duplicate, unchanged, incoming[3], incoming[2]]);
    expect(target[0]).toBe(incoming[4]);
    expect(target[2]).toBe(unchanged);
    expect(target[3]).toBe(incoming[3]);
    // A one-row patch follows the same first-match and append rules.
    expect(upsertRecords(target, [first])).toBe(1);
    const extra = { id: "fresh", value: 9 };
    expect(upsertRecords(target, [extra])).toBe(1);
    expect(target).toEqual([first, duplicate, unchanged, incoming[3], incoming[2], extra]);
  });

  it("scans the host collection once when merging a long session", () => {
    let reads = 0;
    const target = Array.from({ length: 600 }, (_, i) => ({ get id() { reads++; return String(i); } }));
    const incoming = Array.from({ length: 600 }, (_, i) => ({ id: String(i + 300) }));
    expect(upsertRecords(target, [])).toBe(0);
    expect(reads).toBe(0);
    expect(upsertRecords(target, incoming)).toBe(600);
    expect(reads).toBeLessThanOrEqual(600);
    expect(target).toHaveLength(900);
  });

  it("retains host account controls even when a user occurs several times in an archive", () => {
    const at = "2026-05-21T10:00:00.000Z";
    const existing: User = {
      id: "known", createdAt: at, updatedAt: at, displayName: "Former name",
      passwordHash: "host-hash", passwordUpdatedAt: at, passwordResetRequired: false, serverAdmin: false,
      mfa: { totpEnabledAt: at }, scim: { externalId: "host" },
      disabledAt: at, disabledByUserId: gm, disabledReason: "Paused",
    };
    const fresh: User = { id: "new", displayName: "New player", createdAt: at, updatedAt: at, serverAdmin: true };
    const target = [existing];
    expect(upsertUsers(target, [
      fresh, { ...fresh, id: existing.id, passwordHash: "archive-hash" },
      { ...fresh, passwordHash: "later-hash", displayName: "New player renamed" },
      { ...fresh, id: existing.id, displayName: "Current name" },
    ])).toBe(4);
    expect(target).toHaveLength(2);
    expect(target[0]).toStrictEqual({ ...existing, displayName: "Current name" });
    expect(target[1]).toMatchObject({ displayName: "New player renamed", passwordResetRequired: true });
    expect(target[1]?.serverAdmin).toBeUndefined();
    expect(target[1]?.passwordHash).toBeUndefined();
    expect(fresh.serverAdmin).toBe(true);
  });

  it("lets the configured web app preflight streamed confirmation and authenticates the upload before parsing", async () => {
    const app = await buildApp({ store: new MemoryStateStore() });
    const origin = "http://127.0.0.1:5173";
    const url = route + "/stream?mode=upsert&scope=all&expectedReviewFingerprint=" + "a".repeat(64);
    const preflight = (from: string) => app.inject({
      method: "OPTIONS", url, headers: {
        origin: from, "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type,idempotency-key",
      },
    });
    try {
      const check = await preflight(origin);
      expect(check.statusCode).toBe(204);
      expect(check.headers["access-control-allow-origin"]).toBe(origin);
      expect(check.headers["access-control-allow-credentials"]).toBe("true");
      expect(check.headers["access-control-allow-headers"]).toContain("idempotency-key");
      expect(String(check.headers["access-control-max-age"])).toBe("60");
      const denied = await preflight("https://another.invalid");
      expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
      expect(denied.headers["access-control-max-age"]).toBeUndefined();
      const upload = await app.inject({
        method: "POST", url, headers: { origin, "content-type": CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE },
        payload: Buffer.from("not an archive"),
      });
      expect(upload.statusCode).toBe(401);
      expect(upload.headers["access-control-allow-origin"]).toBe(origin);
      expect(upload.headers["access-control-max-age"]).toBeUndefined();
    } finally { await app.close(); }
  });

  it("resolves conflicts on parent-owned rows against existing state", () => {
    const store = new MemoryStateStore();
    const archive = makeArchive(store.state, "camp_demo");
    archive.data.tokens[0]!.sceneId = "incoming-scene";
    const conflicts = findArchiveConflicts(store.state, archive).filter((row) => row.collection === "tokens");
    expect(conflicts).toHaveLength(archive.data.tokens.length);
    expect(campaignIdsForArchiveConflicts(store.state, conflicts)).toEqual(["camp_demo"]);
  });

  it("leaves D&D undo, approvals and level-up previews bound to the source across copies and duplicates", async () => {
    const store = new MemoryStateStore();
    const actor = store.state.actors.find((row) => row.id === "act_valen")!;
    const campaignId = actor.campaignId;
    const dates = { createdAt: actor.createdAt, updatedAt: actor.updatedAt };
    const review = { version: 1, id: "review_source", status: "approved", fingerprint: "previous", validation: { errors: 0, warnings: 0 } };
    actor.data.dnd5eCharacterReview = review;
    store.state.dndRulesMutations.push({
      id: "mutation_source", campaignId, kind: "vitals", status: "applied", committedByUserId: gm, preparedPreviewKey: "previous",
      roots: { actors: [{ actorId: actor.id, before: { data: {}, revision: actor.createdAt }, afterRevision: actor.updatedAt }], items: [] },
      ...dates,
    });
    store.state.pendingAdvancements.push({
      id: "level_source", campaignId, actorId: actor.id, systemId: "dnd-5e-srd", status: "ready", request: { targetLevel: 2 },
      preparedPreviewKey: "previous", actorUpdatedAt: actor.updatedAt, createdByUserId: gm, ...dates,
    });
    const archive = makeArchive(store.state, campaignId);
    const app = await buildApp({ store });
    const post = (options: object) => app.inject({ method: "POST", url: route, headers: headers(), payload: { archive, ...options } });
    try {
      const campaign = store.state.campaigns.find((row) => row.id === campaignId)!;
      const duplicate = await app.inject({
        method: "POST", url: "/api/v1/campaigns/" + campaignId + "/duplicate", headers: headers(),
        payload: { name: "Duplicate", expectedUpdatedAt: campaign.updatedAt },
      });
      expect(duplicate.statusCode, duplicate.body.slice(0, 190)).toBe(201);
      expect(duplicate.json().counts).toMatchObject({ pendingAdvancements: 0, dndRulesMutations: 0 });
      const options = { regenerateIds: true, copyName: "From file" };
      const preview = await post({ ...options, mode: "dry_run", reviewFor: "reject_conflicts" });
      expect(preview.statusCode, preview.body.slice(0, 190)).toBe(200);
      expect(preview.json().conflicts).toEqual([]);
      const result = await post({ ...options, mode: "reject_conflicts", expectedReviewFingerprint: preview.json().review.fingerprint });
      expect(result.statusCode, result.body.slice(0, 190)).toBe(200);
      for (const id of [duplicate.json().campaign.id, result.json().importedCampaignIds[0]]) {
        const copy = store.state.actors.find((row) => row.campaignId === id && row.name === actor.name)!;
        expect(copy.id).not.toBe(actor.id);
        expect(copy.data.dnd5eCharacterReview).toBeUndefined();
        expect(copy.data.hp).toEqual(actor.data.hp);
      }
      expect(store.state.pendingAdvancements).toEqual(archive.data.pendingAdvancements);
      expect(store.state.dndRulesMutations).toEqual(archive.data.dndRulesMutations);
      expect(store.state.actors.find((row) => row.id === actor.id)?.data.dnd5eCharacterReview).toEqual(review);
      // A deliberate original-ID restoration retains the archived ledgers.
      const restore = await post({ mode: "dry_run", reviewFor: "upsert" });
      expect(restore.statusCode, restore.body.slice(0, 190)).toBe(200);
      expect(restore.json().counts).toMatchObject({ pendingAdvancements: 1, dndRulesMutations: 1 });
    } finally { await app.close(); }
  });

  it("keeps named copies private and active without creating foreign user accounts or transferring token control", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const source = makeArchive(store.state, "camp_demo");
    const foreign = { ...store.state.users[0]!, id: "usr_other_table", email: "other-table@example.test" };
    source.data.users.push(foreign);
    source.data.tokens[0]!.ownerUserIds = [foreign.id, gm];
    Object.assign(source.data.campaigns[0]!, {
      visibility: "public", eventSequence: 4521, archivedAt: "2026-01-01T00:00:00.000Z", archivedByUserId: foreign.id,
    });
    const request = (options: object) => app.inject({
      method: "POST", url: route, headers: headers(player), payload: {
        archive: source, copyName: "Second season", regenerateIds: true, ...options,
      },
    });
    try {
      const preview = await request({ mode: "dry_run", reviewFor: "reject_conflicts" });
      expect(preview.statusCode, preview.body.slice(0, 190)).toBe(200);
      expect(preview.json().counts.users).toBe(0);
      const applied = await request({ mode: "reject_conflicts", expectedReviewFingerprint: preview.json().review.fingerprint });
      expect(applied.statusCode, applied.body.slice(0, 190)).toBe(200);
      expect(store.state.users.some((user) => user.id === foreign.id)).toBe(false);
      const campaignId = applied.json().importedCampaignIds[0];
      const copy = store.state.campaigns.find((campaign) => campaign.id === campaignId)!;
      expect(copy).toMatchObject({ visibility: "private", ownerUserId: player, eventSequence: 0 });
      expect(copy.archivedAt).toBeUndefined();
      expect(copy.archivedByUserId).toBeUndefined();
      const scenes = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaignId).map((scene) => scene.id));
      expect(store.state.tokens.find((row) => scenes.has(row.sceneId))!.ownerUserIds).toEqual([player]);
    } finally { await app.close(); }
  });

  it("requires fresh installation and delegated rights in a named copy while keeping AI and completed history", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const { id: campaignId, createdAt, updatedAt } = store.state.campaigns[0]!;
    const base = { campaignId, createdAt, updatedAt };
    const pluginId = "example-macro-plugin";
    store.state.permissionGrants.push(
      { ...base, id: "grant_addon", subjectType: "plugin", subjectId: pluginId, permissions: ["plugin.configure"] },
      { ...base, id: "grant_role", subjectType: "role", subjectId: "player", permissions: ["dice.roll"] },
    );
    store.state.pluginStorage.push({
      ...base, id: "stored", pluginId, key: "private-settings", value: { weather: "winter" }, updatedByType: "user", updatedById: gm,
    });
    const proposal = { ...base, summary: "Review", changesJson: [], diffJson: {}, approvalRequired: true };
    for (const status of ["draft", "pending", "approved", "applied", "rejected"] as const) {
      store.state.proposals.push({ ...proposal, id: "plugin_" + status, createdByType: "plugin", sourceId: pluginId, title: status, status });
    }
    store.state.proposals.push({ ...proposal, id: "ai_pending", createdByType: "ai", title: "AI plan", status: "pending" });
    const archive = makeArchive(store.state, campaignId);
    archive.data.scenes[0]!.permissions = { [player]: ["scene.update"] };
    archive.data.actors[0]!.permissions = { [player]: ["actor.readPrivate"] };
    const post = (options: object) => app.inject({ method: "POST", url: route, headers: headers(), payload: { archive, ...options } });
    try {
      const options = { regenerateIds: true, copyName: "Fresh" };
      const preview = await post({ ...options, mode: "dry_run", reviewFor: "reject_conflicts" });
      expect(preview.statusCode, preview.body.slice(0, 190)).toBe(200);
      expect(preview.json().counts).toMatchObject({ pluginStorage: 0, permissionGrants: 1, proposals: 3 });
      const applied = await post({ ...options, mode: "reject_conflicts", expectedReviewFingerprint: preview.json().review.fingerprint });
      expect(applied.statusCode, applied.body.slice(0, 190)).toBe(200);
      const id = applied.json().importedCampaignIds[0];
      const copied = (row: { campaignId: string }) => row.campaignId === id;
      expect(store.state.permissionGrants.filter(copied).map((row) => row.subjectType)).toEqual(["role"]);
      expect(store.state.pluginStorage.filter(copied)).toEqual([]);
      expect(store.state.scenes.find(copied)?.permissions).toBeUndefined();
      expect(store.state.actors.find(copied)?.permissions).toEqual({});
      expect(store.state.proposals.filter(copied).map((row) => row.title).sort()).toEqual(["AI plan", "applied", "rejected"]);
      expect(store.state.pluginStorage).toEqual(archive.data.pluginStorage);
      expect(store.state.proposals.filter((row) => row.campaignId === campaignId)).toEqual(archive.data.proposals);
      const legacy = await post({ regenerateIds: true, mode: "dry_run" });
      expect(legacy.statusCode, legacy.body.slice(0, 190)).toBe(200);
      expect(legacy.json().counts).toMatchObject({ pluginStorage: 1, permissionGrants: 2, proposals: 6 });
    } finally { await app.close(); }
  });

  it("keeps foreign logins out of imports by ordinary campaign owners", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const archive = structuredClone(makeArchive(store.state, "camp_demo"));
      const at = archive.exportedAt;
      archive.data.users.push({ id: "external", displayName: "Guest", email: "guest@example.test", createdAt: at, updatedAt: at });
      const response = await app.inject({ method: "POST", url: route, headers: headers(),
        payload: { archive, mode: "upsert", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
      expect(response.statusCode, response.body.slice(0, 160)).toBe(200);
      expect(response.json().importWarnings).toContainEqual(expect.stringContaining("Accounts unknown"));
      expect(store.state.users.find(user => user.id === "external")).toBeUndefined();
    } finally { await app.close(); }
  });

  it("rejects excessive vision geometry in both preview and application before replacing local records", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const archive = structuredClone(makeArchive(store.state, "camp_demo"));
      const scene = archive.data.scenes[0]!;
      const count = scene.walls.length;
      scene.walls = Array.from({ length: 320 }, (_, i) => ({ ...scene.walls[0]!, id: "wall-" + i,
        x1: 15, y1: 15, x2: 50, y2: 50 }));
      scene.lights = Array.from({ length: 2 }, (_, i) => ({ ...scene.lights[0]!, id: "light-" + i, x: 32, y: 32, radius: 120, shadows: true }));
      for (const options of [{ mode: "dry_run", reviewFor: "upsert" }, { mode: "upsert" }]) {
        const result = await app.inject({ method: "POST", url: route, headers: headers(),
          payload: { archive, ...options, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
        expect(result.statusCode, result.body.slice(0, 200)).toBe(422);
        expect(result.json().error).toBe("scene_vision_budget_exceeded");
        expect(store.state.scenes[0]!.walls).toHaveLength(count);
      }
    } finally { await app.close(); }
  });

  it("prevents a second active combat in an archive or a merge with a retained fight", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const campaign = store.state.campaigns[0]!;
    const active = { id: "fight", campaignId: campaign.id, active: true, round: 1, turnIndex: 0,
      combatants: [], createdAt: campaign.updatedAt, updatedAt: campaign.updatedAt };
    store.state.combats = [active];
    const archive = structuredClone(makeArchive(store.state, campaign.id));
    const other = { ...active, id: "another" };
    const restore = (options: object) => app.inject({ method: "POST", url: route, headers: headers(),
      payload: { archive, expectedUpdatedAt: campaign.updatedAt, ...options } });
    try {
      for (const fights of [[active, other], [other]]) {
        archive.data.combats = fights;
        for (const options of [{ mode: "dry_run", reviewFor: "upsert" }, { mode: "upsert" }]) {
          const result = await restore(options);
          expect(result.statusCode, result.body.slice(0, 200)).toBe(400);
          expect(result.json().message).toContain("multiple active combats");
          expect(store.state.combats).toEqual([active]);
        }
      }
      archive.data.combats = [{ ...active, active: false }, other];
      const result = await restore({ mode: "upsert" });
      expect(result.statusCode, result.body.slice(0, 200)).toBe(200);
      expect(store.state.combats.filter((row) => row.active).map((row) => row.id)).toEqual([other.id]);
    } finally { await app.close(); }
  });

  it("checks active scenes after conflict filtering and permits an exclusive switch or unchanged restore", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const previous = structuredClone(makeArchive(store.state, "camp_demo"));
    const first = previous.data.scenes[0]!;
    const restore = (archive: CampaignArchive, options: object) => app.inject({
      method: "POST", url: route, headers: headers(), payload: { archive, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt, ...options },
    });
    const active = () => store.state.scenes.filter((row) => row.active).map((row) => row.id);
    try {
      const created = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/scenes", headers: headers(),
        payload: { name: "Hilltop", active: true, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
      });
      expect(created.statusCode, created.body).toBe(200);
      const second = created.json().id;
      expect(active()).toEqual([second]);
      for (const options of [{ mode: "dry_run", reviewFor: "upsert" }, { mode: "upsert" }]) {
        const denied = await restore(previous, options);
        expect(denied.statusCode, denied.body.slice(0, 190)).toBe(400);
        expect(denied.json().message).toContain("New independent campaign");
      }
      expect(active()).toEqual([second]);
      expect(store.state.campaignArchiveImportOperations).toHaveLength(0);
      expect((await restore(previous, { mode: "dry_run", reviewFor: "skip_conflicts" })).statusCode).toBe(200);
      const both = structuredClone(makeArchive(store.state, "camp_demo"));
      for (const scene of both.data.scenes) scene.active = scene.id === first.id;
      for (const archive of [both, previous]) {
        const result = await restore(archive, { mode: "upsert" });
        expect(result.statusCode, result.body.slice(0, 190)).toBe(200);
        expect(active()).toEqual([first.id]);
      }
    } finally { await app.close(); }
  });

  it("blocks ambiguous new campaigns and repairs an existing double activation by saving the chosen map", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const first = store.state.scenes[0]!;
    store.state.scenes.push({ ...first, id: "scn_second_active", name: "Hilltop" });
    const archive = makeArchive(store.state, "camp_demo");
    const duplicate = () => app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/duplicate", headers: headers(),
      payload: { expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
    });
    const restore = (options: object) => app.inject({ method: "POST", url: route, headers: headers(), payload: { archive, ...options } });
    try {
      for (const result of [
        await duplicate(),
        await restore({ mode: "reject_conflicts", regenerateIds: true, copyName: "New table" }),
      ]) {
        expect(result.statusCode, result.body.slice(0, 190)).toBe(400);
        expect(result.json().message).toContain("choose Save");
      }
      expect(store.state.campaigns).toHaveLength(1);
      const unaffected = await restore({ mode: "dry_run", scope: "selected_collections", collections: ["actors"] });
      expect(unaffected.statusCode, unaffected.body.slice(0, 190)).toBe(200);
      const saved = await app.inject({
        method: "PATCH", url: "/api/v1/scenes/" + first.id, headers: headers(),
        payload: { active: true, expectedUpdatedAt: first.updatedAt },
      });
      expect(saved.statusCode, saved.body.slice(0, 190)).toBe(200);
      expect(store.state.scenes.filter((scene) => scene.active).map((scene) => scene.id)).toEqual([first.id]);
      const copied = await duplicate();
      expect(copied.statusCode, copied.body.slice(0, 190)).toBe(201);
      const active = store.state.scenes.filter((scene) => scene.active);
      expect(active).toHaveLength(2);
      expect(new Set(active.map((scene) => scene.campaignId)).size).toBe(2);
    } finally { await app.close(); }
  });

  it("pins the original source, scope, action, campaign and touched records including nested edits", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const archive = structuredClone(makeArchive(store.state, "camp_demo"));
    const desired = archive.data.actors.find((row) => row.id === "act_valen")!;
    const current = store.state.actors.find((row) => row.id === desired.id)!;
    desired.name = "Restored adventurer";
    const before = store.state.campaigns[0]!;
    const post = (source: CampaignArchive, options: object, user = gm, key?: string) =>
      app.inject({ method: "POST", url: route, headers: headers(user, key), payload: { archive: source, ...options } });
    try {
      const preview = await post(archive, { mode: "dry_run", reviewFor: "upsert" });
      expect(preview.statusCode, preview.body.slice(0, 220)).toBe(200);
      const { review } = preview.json();
      expect(review.targets).toEqual([{ id: before.id, name: before.name, updatedAt: before.updatedAt }]);
      expect(review.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(store.state.campaignArchiveImportOperations).toHaveLength(0);
      expect(current.name).not.toBe(desired.name);
      const commit = { mode: "upsert", expectedUpdatedAt: before.updatedAt, expectedReviewFingerprint: review.fingerprint };
      const changed = structuredClone(archive);
      changed.data.actors[0]!.name = "Unreviewed";
      for (const response of [
        await post(changed, commit), await post(archive, { ...commit, scope: "assets_only" }),
        await post(archive, { ...commit, mode: "skip_conflicts" }),
      ]) expect(response.statusCode, response.body.slice(0, 190)).toBe(409);
      expect((await post(archive, commit, player)).statusCode).toBe(403);
      current.name = "Concurrent edit";
      expect((await post(archive, commit)).statusCode).toBe(409);
      expect(store.state.campaigns[0]!.updatedAt).toBe(before.updatedAt);
      expect(store.state.actors.find((row) => row.id === current.id)!.name).toBe("Concurrent edit");
      const next = await post(archive, { mode: "dry_run", reviewFor: "upsert" });
      const accepted = { ...commit, expectedReviewFingerprint: next.json().review.fingerprint };
      const key = randomUUID();
      const applied = await post(archive, accepted, gm, key);
      expect(applied.statusCode, applied.body.slice(0, 270)).toBe(200);
      expect(store.state.actors.find((row) => row.id === current.id)!.name).toBe(desired.name);
      expect((await post(archive, accepted, gm, key)).body).toEqual(applied.body);
      expect(store.state.campaignArchiveImportOperations).toHaveLength(1);
    } finally { await app.close(); }
  });

  it.each(["json", "stream"])("creates one independent %s campaign under the importer and keeps the original intact", async (kind) => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const streamed = kind === "stream";
      const source = await app.inject({
        method: "GET", url: "/api/v1/campaigns/camp_demo/export" + (streamed ? "/stream" : ""), headers: { "x-user-id": gm },
      });
      expect(source.statusCode).toBe(200);
      const invoke = (options: Record<string, string>, user = player, key?: string) => streamed
        ? app.inject({
          method: "POST", url: route + "/stream?" + new URLSearchParams({ regenerateIds: "true", ...options }),
          headers: { ...headers(user, key), "content-type": CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE }, payload: source.rawPayload,
        }) : app.inject({
          method: "POST", url: route, headers: headers(user, key), payload: { archive: source.json(), regenerateIds: true, ...options },
        });
      const copyName = "My independent game";
      const dry = { mode: "dry_run", reviewFor: "reject_conflicts", copyName };
      const wrongScope = await invoke({ ...dry, scope: "assets_only" });
      expect(wrongScope.statusCode).toBe(400);
      const preview = await invoke(dry);
      expect(preview.statusCode, preview.body.slice(0, 220)).toBe(200);
      const { review } = preview.json();
      expect(review.targets).toEqual([]);
      expect(review.mode).toBe("reject_conflicts");
      expect((await invoke(dry)).json().review.fingerprint).toBe(review.fingerprint);
      const accepted = { mode: "reject_conflicts", copyName, expectedReviewFingerprint: review.fingerprint };
      expect((await invoke(accepted, gm)).statusCode).toBe(409);
      expect((await invoke({ ...accepted, copyName: "Other name" })).statusCode).toBe(409);
      expect(store.state.campaigns).toHaveLength(1);
      const key = randomUUID();
      const result = await invoke(accepted, player, key);
      expect(result.statusCode, result.body.slice(0, 260)).toBe(200);
      expect((await invoke(accepted, player, key)).body).toBe(result.body);
      expect(store.state.campaigns).toHaveLength(2);
      const [id] = result.json().importedCampaignIds;
      const created = store.state.campaigns.find((row) => row.id === id)!;
      expect(created).toMatchObject({ name: copyName, ownerUserId: player });
      expect(store.state.members.filter((row) => row.campaignId === id)).toMatchObject([{ role: "owner", userId: player }]);
      expect(store.state.actors.filter((row) => row.campaignId === id).every((row) => row.ownerUserId === player)).toBe(true);
      expect(store.state.campaigns[0]).toMatchObject({ id: "camp_demo", name: "The Ember Vault", ownerUserId: gm });
      expect(store.state.campaignArchiveImportOperations).toHaveLength(1);
    } finally { await app.close(); }
  });
});
