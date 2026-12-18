import { randomUUID } from "node:crypto";
import { makeArchive, type CampaignArchive } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { campaignIdsForArchiveConflicts, findArchiveConflicts } from "./archive-operations.js";
import { CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE } from "./archive-stream.js";
import { MemoryStateStore } from "./store.js";

const route = "/api/v1/import/campaign";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const headers = (userId = gm, key = randomUUID() as string) => ({ "x-user-id": userId, "idempotency-key": key });

describe("reviewed campaign imports", () => {
  it("resolves conflicts on parent-owned rows against existing state", () => {
    const store = new MemoryStateStore();
    const archive = makeArchive(store.state, "camp_demo");
    archive.data.tokens[0]!.sceneId = "incoming-scene";
    const conflicts = findArchiveConflicts(store.state, archive).filter((row) => row.collection === "tokens");
    expect(conflicts).toHaveLength(archive.data.tokens.length);
    expect(campaignIdsForArchiveConflicts(store.state, conflicts)).toEqual(["camp_demo"]);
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
