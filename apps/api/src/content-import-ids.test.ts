import { randomUUID } from "node:crypto";
import { routes } from "@open-tabletop/api-contracts";
import type { ContentImportBatch } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { contentImportRecordId, normalizeContentImportEntity, normalizeContentImportSource } from "./archive-operations.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const campaign = "camp_demo";
const actorPrefix = `act_imp_${campaign}_`;
const headers = (userId = gm) => ({ "x-user-id": userId, "idempotency-key": randomUUID() });
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });

async function fixture(store = new MemoryStateStore()) {
  const app = await buildApp({ store });
  cleanup.push(() => app.close());
  const preview = async (entities: object[]) => {
    const response = await app.inject({
      method: "POST", url: routes.contentImportPreview(campaign), headers: headers(),
      payload: { source: { sourceType: "manual", sourceName: "Campaign notes" }, entities }
    });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    return response.json<ContentImportBatch>();
  };
  const apply = (batch: ContentImportBatch) => app.inject({
    method: "POST", url: routes.contentImportApply(batch.id), headers: headers(),
    payload: { expectedUpdatedAt: batch.updatedAt, selectedEntityIds: batch.selectedEntityIds }
  });
  return { app, store, preview, apply };
}

describe("content import record IDs", () => {
  it("keeps ordinary IDs stable and uses the complete source and campaign for longer records", () => {
    const source = normalizeContentImportSource(undefined, gm);
    const entity = (id: string) => normalizeContentImportEntity({ id, kind: "actor", name: "Scout" }, source);
    const boundary = "a".repeat(128 - actorPrefix.length);
    expect(contentImportRecordId(campaign, entity(boundary))).toBe(actorPrefix + boundary);
    const id = contentImportRecordId(campaign, entity(boundary + "1"));
    expect(id).toMatch(/^act_imp_[a-f0-9]{64}$/);
    expect(contentImportRecordId(campaign, entity(boundary + "1"))).toBe(id);
    expect(contentImportRecordId(campaign, entity(boundary + "2"))).not.toBe(id);
    expect(contentImportRecordId("camp_other", entity(boundary + "1"))).not.toBe(id);
  });

  it("routes existing long IDs without bypassing revisions, ownership or duplicate checks", async () => {
    const store = new MemoryStateStore();
    const sourceId = "a".repeat(512 - actorPrefix.length);
    const actor = {
      ...store.state.actors.find((record) => record.campaignId === campaign)!,
      id: actorPrefix + sourceId, name: "Legacy scout", ownerUserId: gm
    };
    store.state.actors.push(actor, { ...actor, id: actor.id + "x" });
    const { app, preview, apply } = await fixture(store);
    const url = routes.actor(actor.id);
    expect((await app.inject({ method: "GET", url, headers: headers() })).json().id).toBe(actor.id);
    expect((await app.inject({ method: "GET", url: routes.actor(actor.id + "x"), headers: headers() })).statusCode).toBe(414);
    const payload = { name: "Revised scout", expectedUpdatedAt: actor.updatedAt };
    const patch = (user?: string) => app.inject({ method: "PATCH", url, headers: headers(user), payload });
    expect((await patch("usr_demo_player")).statusCode).toBe(403);
    expect((await patch()).statusCode).toBe(200);
    expect((await patch()).statusCode).toBe(409);
    const batch = await preview([{ id: sourceId, kind: "actor", name: "Duplicate scout" }]);
    const duplicate = await apply(batch);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error).toBe("content_import_apply_failed");
    expect(store.state.actors.some((candidate) => candidate.name === "Duplicate scout")).toBe(false);
  });

  it("preserves source receipts, typed forward references, direct reads and rollback", async () => {
    const { app, store, preview, apply } = await fixture();
    const sourceId = "a".repeat(600);
    const oldActor = actorPrefix + sourceId;
    const oldJournal = `jnl_imp_${campaign}_${sourceId}2`;
    const batch = await preview([
      { id: "gear", kind: "item", name: "Lantern", data: { actorId: oldActor } },
      { id: "notes", kind: "journal", name: "Index", data: { parentId: oldJournal, body: oldActor } },
      { id: "letter", kind: "handout", name: "Letter", data: { visibleToActorIds: [oldActor] } },
      { id: sourceId, kind: "actor", name: "Scout" },
      { id: sourceId + "2", kind: "journal", name: "Logbook" },
      { id: "b".repeat(90), kind: "actor", name: "Guide" }
    ]);
    const response = await apply(batch);
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    const applied = response.json<ContentImportBatch>();
    const id = (source: string) => applied.appliedRecords.find((record) => record.entityId === source)!.id;
    expect(id(sourceId)).toMatch(/^act_imp_[a-f0-9]{64}$/);
    expect(store.state.items.find((item) => item.id === id("gear"))?.actorId).toBe(id(sourceId));
    expect(store.state.journals.find((entry) => entry.id === id("notes"))).toMatchObject({
      parentId: id(sourceId + "2"), body: oldActor
    });
    expect(store.state.handouts.find((entry) => entry.id === id("letter"))?.visibleToActorIds).toEqual([id(sourceId)]);
    expect(id("b".repeat(90))).toBe(actorPrefix + "b".repeat(90));
    for (const actor of [id(sourceId), id("b".repeat(90))]) {
      const read = await app.inject({ method: "GET", url: routes.actor(actor), headers: headers() });
      expect(read.statusCode).toBe(200);
      expect(read.json().id).toBe(actor);
    }
    const rollback = await app.inject({
      method: "POST", url: routes.contentImportRollback(applied.id), headers: headers(),
      payload: { expectedUpdatedAt: applied.updatedAt }
    });
    expect(rollback.statusCode, rollback.body.slice(0, 200)).toBe(200);
    expect(store.state.actors.some((actor) => actor.id === id(sourceId))).toBe(false);
  });
});
