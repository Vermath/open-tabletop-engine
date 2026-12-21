import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CharacterAdvancementHistory, CharacterDuplicatePreview } from "@open-tabletop/api-contracts";
import { createTimestamped, emptyState, makeArchive, seedState, type Actor, type Item } from "@open-tabletop/core";
import { dnd5eSrdCompendium } from "@open-tabletop/system-sdk";
import { buildApp } from "./app.js";
import { archiveWithRegeneratedIds, mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { historiesMatchActors } from "./character-history-archive.js";
import { MemoryStateStore, type StateStore } from "./store.js";
import { SqliteStateStore } from "./sqlite-store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const owner = "usr_demo_player";
const other = "usr_other";
const address = (actor: Actor) => `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
let store: StateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const get = (actor: Actor, suffix: string, user = gm) => app.inject({ url: address(actor) + suffix, headers: { "x-user-id": user } });
const post = (actor: Actor, suffix: string, payload: object, user = gm, key: string = randomUUID()) =>
  app.inject({ method: "POST", url: address(actor) + suffix, payload, headers: { "x-user-id": user, "idempotency-key": key } });
const history = async (actor: Actor, user = gm) => {
  const response = await get(actor, "/advancement/history", user);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<CharacterAdvancementHistory>();
};
const owned = (actor: Actor) => store.state.items.filter((row) => row.actorId === actor.id);
const generic = () => store.state.actors.find((row) => row.id === "act_generic_demo")!;
const current = (actor: Actor) => store.state.actors.find((row) => row.id === actor.id)!;

beforeEach(async () => {
  const state = seedState();
  state.users.push(createTimestamped("usr", { id: other, displayName: "Another player" }));
  state.members.push(createTimestamped("mem", { campaignId, userId: other, role: "player" }));
  state.organizationMembers.push(createTimestamped("om", { organizationId: "org_demo", userId: other, role: "member" }));
  store = new MemoryStateStore(state);
  app = await buildApp({ store, rateLimit: { enabled: false } });
});

afterEach(async () => { await app?.close(); });

async function multiclass() {
  const actor: Actor = createTimestamped("act", {
    campaignId, systemId: "dnd-5e-srd", ownerUserId: owner, type: "character", name: "Ellin", permissions: {},
    data: {
      class: "Fighter", level: 1, hp: { current: 10, max: 12 }, hitDice: { current: 1, max: 1, size: "d10" },
      attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 14, wisdom: 10, charisma: 8 },
      notes: "Not a timeline field",
    },
  });
  const spells = dnd5eSrdCompendium().filter((entry) => entry.type === "spell" && entry.data.level === 1 &&
    Array.isArray(entry.data.classes) && entry.data.classes.some((value) => String(value).toLowerCase() === "wizard")).slice(0, 6);
  const ids = spells.map((spell) => spell.id);
  const original: Item = createTimestamped("itm", {
    campaignId, actorId: actor.id, systemId: actor.systemId, type: "spell", name: "An old transcription",
    data: { ...spells[0]!.data, compendiumId: ids[0], prepared: false, privateText: "Never show this in history" },
  });
  store.state.actors.push(structuredClone(actor));
  store.state.items.push(structuredClone(original));
  const preview = await post(actor, "/rules-preview", {
    operation: "advancement", prepare: true, className: "Wizard", hitPointMode: "fixed",
    wizardSpellbookAdditions: ids, classPreparedSpellChoices: ids.slice(0, 4),
  }, owner, "wizard-preview");
  expect(preview.statusCode, preview.body).toBe(200);
  expect(preview.json().status, JSON.stringify(preview.json().blockers)).toBe("ready");
  const command = { preparedPreviewKey: "wizard-preview", expectedUpdatedAt: actor.updatedAt };
  const response = await post(actor, "/advance", command, owner, "enter-wizard");
  expect(response.statusCode, response.body).toBe(200);
  expect((await post(actor, "/advance", command, owner, "enter-wizard")).headers["idempotency-replayed"]).toBe("true");
  return { actor, original };
}

describe("private advancement timeline", () => {
  it("restores an entire multiclass level including an existing spell and five new spells exactly once", async () => {
    const { actor, original } = await multiclass();
    const advanced = structuredClone(current(actor));
    expect(owned(actor)).toHaveLength(6);
    expect(owned(actor).find((row) => row.id === original.id)).toMatchObject({
      name: original.name,
      data: { preparedForClass: "Wizard", prepared: true, inSpellbook: true, privateText: original.data.privateText },
    });
    const available = await history(actor);
    expect(available.entries).toHaveLength(1);
    const entry = available.entries[0]!;
    expect(entry.title).toBe("Wizard 1");
    expect(entry.changes).toContainEqual({ label: "Classes", before: "Fighter 1", after: "Fighter 1 / Wizard 1" });
    expect(entry.addedSpells).toHaveLength(5);
    expect(entry.updatedSpells).toHaveLength(1);
    expect(JSON.stringify(available)).not.toMatch(/checkpoint|Never show this|Not a timeline field|usr_demo|actorId.*itm_/);
    expect(available.undo).toEqual({ expectedUpdatedAt: advanced.updatedAt, entryId: entry.id });
    expect(await history(actor, owner)).toMatchObject({ entries: [entry], undoUnavailable: expect.stringContaining("GM") });
    expect((await get(actor, "/advancement/history", other)).statusCode).toBe(403);
    const path = "/advancement/undo";
    const undo = available.undo!;
    expect((await post(actor, path, undo, owner)).statusCode).toBe(403);
    expect((await post(actor, path, { ...undo, expectedUpdatedAt: actor.updatedAt })).statusCode).toBe(409);
    expect((await post(actor, path, { ...undo, entryId: "unknown" })).statusCode).toBe(409);
    expect((await post(actor, path, { ...undo, data: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: address(actor) + path, headers: { "x-user-id": gm }, payload: undo })).statusCode).toBe(400);
    expect(current(actor)).toEqual(advanced);

    const restored = await post(actor, path, undo, gm, "undo-wizard");
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json()).toEqual({ actorId: actor.id, updatedAt: current(actor).updatedAt, itemCount: 1 });
    expect(current(actor).data).toEqual(actor.data);
    expect(current(actor).updatedAt > advanced.updatedAt).toBe(true);
    expect(owned(actor)).toEqual([{ ...original, updatedAt: current(actor).updatedAt }]);
    expect((await post(actor, path, undo, gm, "undo-wizard")).headers["idempotency-replayed"]).toBe("true");
    expect((await post(actor, path, undo)).statusCode).toBe(409);
    expect(await history(actor)).toMatchObject({ entries: [{ undoneAt: current(actor).updatedAt }] });
    expect(store.state.characterHistories[0]).not.toHaveProperty("checkpoint");
    expect(store.state.auditLogs.filter((row) => row.action === "system.actor.advancementUndone")).toHaveLength(1);
  });

  it("keeps a later spell edit intact even if its revision is unchanged", async () => {
    const { actor } = await multiclass();
    const undo = (await history(actor)).undo!;
    owned(actor)[2]!.name = "Revised";
    const expected = structuredClone(owned(actor));
    const unavailable = await history(actor);
    expect(unavailable.undo).toBeUndefined();
    expect(unavailable.undoUnavailable).toContain("items changed");
    expect((await post(actor, "/advancement/undo", undo)).statusCode).toBe(409);
    expect(owned(actor)).toEqual(expected);
    expect(current(actor).data.level).toBe(2);
  });

  it("blocks a later actor revision and exposes no historical notes on a share or after it is revoked", async () => {
    const actor = generic();
    const result = await post(actor, "/advance", { optionId: "level-up", expectedUpdatedAt: actor.updatedAt }, owner);
    expect(result.statusCode, result.body).toBe(200);
    const available = await history(actor);
    expect(available.entries[0]?.title).toBe("Level 2");
    actor.permissions[other] = ["actor.readPrivate"];
    expect((await history(actor, other)).entries).toEqual(available.entries);
    delete actor.permissions[other];
    expect((await get(actor, "/advancement/history", other)).statusCode).toBe(403);
    actor.updatedAt = "2099-01-01T00:00:00.000Z";
    expect((await post(actor, "/advancement/undo", available.undo!)).statusCode).toBe(409);
    expect(actor.data.level).toBe(2);
  });

  it("copies summaries with a campaign, rejects forged inverses, and never treats imported history as undo authority", async () => {
    const actor = generic();
    expect((await post(actor, "/advance", { optionId: "level-up" })).statusCode).toBe(200);
    const archive = makeArchive(store.state, campaignId);
    const row = archive.data.characterHistories[0]!;
    expect(row.entries[0]?.title).toBe("Level 2");
    expect(row).not.toHaveProperty("checkpoint");
    const options = { maxAssetBytes: 100_000 };
    expect(validateCampaignArchiveShape(archive, options)).toMatchObject({ ok: true });
    const copy = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo", independent: true });
    expect(copy.data.characterHistories[0]?.actorId).not.toBe(actor.id);
    expect(historiesMatchActors(store.state, copy.data)).toBe(true);
    const destination = emptyState();
    mergeArchive(destination, copy);
    expect(destination.characterHistories[0]?.entries[0]?.fromArchive).toBe(true);
    row.checkpoint = store.state.characterHistories[0]!.checkpoint!;
    expect(validateCampaignArchiveShape(archive, options)).toMatchObject({ ok: false, error: expect.stringContaining("summaries") });
    mergeArchive(store.state, archive);
    const restored = await history(actor);
    expect(restored.undoUnavailable).toContain("Imported history");
    expect(restored.undo).toBeUndefined();
    expect(store.state.characterHistories[0]?.checkpoint).toBeUndefined();
    row.campaignId = "camp_other";
    expect(historiesMatchActors(destination, archive.data)).toBe(false);
  });

  it("survives a SQLite restart and removes the history with its actor", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-advancement-"));
    const file = join(dir, "table.sqlite");
    let host = new SqliteStateStore(file);
    try {
      await app.close();
      store = host;
      app = await buildApp({ store });
      const actor = generic();
      expect((await post(actor, "/advance", { optionId: "level-up" })).statusCode).toBe(200);
      const undo = (await history(actor)).undo!;
      await app.close();
      host.close();
      store = host = new SqliteStateStore(file);
      app = await buildApp({ store });
      expect((await history(actor)).undo).toEqual(undo);
      const result = await post(actor, "/advancement/undo", undo);
      expect(result.statusCode, result.body).toBe(200);
      const removed = await app.inject({
        method: "DELETE", url: "/api/v1/actors/" + actor.id + "?expectedUpdatedAt=" + encodeURIComponent(current(actor).updatedAt),
        headers: { "x-user-id": gm, "idempotency-key": "remove-character" },
      });
      expect(removed.statusCode, removed.body).toBe(200);
      expect(store.state.characterHistories).toEqual([]);
    } finally { await app.close(); host.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("independent character copies", () => {
  async function preview(actor: Actor) {
    const response = await get(actor, "/duplicate");
    expect(response.statusCode, response.body).toBe(200);
    const { expectedUpdatedAt, reviewHash } = response.json<CharacterDuplicatePreview>();
    return { name: "Fresh adventurer", expectedUpdatedAt, reviewHash };
  }

  it("keeps pinned rules, remaps carried items and creates no token, owner grants, offers or live effects", async () => {
    const source = store.state.actors.find((actor) => actor.id === "act_valen")!;
    source.permissions[other] = ["actor.readPrivate"];
    source.characterClaimOffered = true;
    source.characterClaimOfferedByUserId = gm;
    const gear = (id: string, type: string, data: Item["data"]) => createTimestamped("itm", {
      id, actorId: source.id, campaignId, systemId: source.systemId, type, name: id, data,
    });
    store.state.items.push(
      gear("original_pack", "gear", { capacityLb: 50 }),
      gear("original_arrows", "gear", { ammunition: "arrow", dnd5eInventory: { version: 1, quantity: 12, parentItemId: "original_pack", ammunitionSpent: 4 } }),
      gear("original_bow", "weapon", { ammunition: "arrow", dnd5eInventory: { version: 1, ammunitionSourceItemId: "original_arrows" } }),
    );
    Object.assign(source.data, {
      dnd5eCharacterReview: { id: "prior" }, dnd5eCustomClasses: [{ name: "Pioneer" }], armorClassIntent: { reason: "private decision" },
      conditions: [{ id: "prone" }], activeEffects: [{ source: "battle" }], rulesEngine: { concentration: { rollId: "concentration" }, attunedItemIds: ["original_bow"] },
      dnd5eCharacterCreation: { options: { abilityScoreMethod: "rolled", abilityScores: { dexterity: 12 }, scoreRoll: { rollId: "privateRoll" } } },
    });
    store.save();
    store.flush?.();
    const initial = structuredClone(source);
    const items = structuredClone(owned(source));
    const count = store.state.actors.length;
    const request = await preview(source);
    expect((await get(source, "/duplicate", owner)).statusCode).toBe(403);
    expect((await post(source, "/duplicate", request, other)).statusCode).toBe(403);
    expect((await post(source, "/duplicate", { ...request, ownerUserId: other })).statusCode).toBe(400);
    expect((await post(source, "/duplicate", { ...request, name: "  " })).statusCode).toBe(400);
    expect((await post(source, "/duplicate", { ...request, name: source.name })).statusCode).toBe(409);

    const response = await post(source, "/duplicate", request, gm, "copy-of-valen");
    expect(response.statusCode, response.body).toBe(201);
    const copy = store.state.actors.find((actor) => actor.id === response.json().actorId)!;
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe(request.name);
    expect(copy.ownerUserId).toBe(gm);
    expect(copy.permissions).toEqual({});
    expect(copy.characterClaimOffered).toBeUndefined();
    expect(copy.characterClaimOfferedByUserId).toBeUndefined();
    expect(copy.data.dnd5eCustomClasses).toEqual(source.data.dnd5eCustomClasses);
    expect(copy.data.dnd5eCharacterCreation).toEqual({ options: { abilityScoreMethod: "manual", abilityScores: { dexterity: 12 } } });
    expect(copy.data.conditions).toEqual([]);
    expect(JSON.stringify(copy)).not.toMatch(/prior|privateRoll|original_bow|concentration|private decision|battle/);
    expect(store.state.tokens.some((token) => token.actorId === copy.id)).toBe(false);
    const copied = owned(copy);
    expect(copied).toHaveLength(items.length);
    expect(copied.every((item) => !items.some(({ id }) => id === item.id))).toBe(true);
    const pack = copied.find((item) => item.name === "original_pack")!;
    const arrows = copied.find((item) => item.name === "original_arrows")!;
    const bow = copied.find((item) => item.name === "original_bow")!;
    expect(arrows.data.dnd5eInventory).toMatchObject({ quantity: 12, parentItemId: pack.id });
    expect(arrows.data.dnd5eInventory).not.toHaveProperty("ammunitionSpent");
    expect(bow.data.dnd5eInventory).toMatchObject({ ammunitionSourceItemId: arrows.id });
    expect(copy.data.attunedItemIds).toEqual([bow.id]);
    expect((await get(copy, "/sheet", owner)).statusCode).toBe(403);
    expect((await history(copy)).entries).toEqual([]);
    expect(current(source)).toEqual(initial);
    expect(owned(source)).toEqual(items);

    for (const rotate of [false, true]) {
      if (rotate) store.state.idempotencyRecords = [];
      const retry = await post(source, "/duplicate", request, gm, "copy-of-valen");
      expect(retry.statusCode, retry.body).toBe(201);
      expect(retry.headers["idempotency-replayed"]).toBe("true");
      expect(retry.json().actorId).toBe(copy.id);
    }
    expect((await post(source, "/duplicate", { ...request, name: "Another copy" }, gm, "copy-of-valen")).statusCode).toBe(409);
    expect(store.state.actors).toHaveLength(count + 1);
    expect(store.state.auditLogs.filter((row) => row.action === "actor.duplicate")).toHaveLength(1);
  });

  it("checks revision, inventory membership, and active permissions before any write or replay", async () => {
    const source = generic();
    const count = store.state.actors.length;
    const command = await preview(source);
    store.state.items.push(createTimestamped("itm", {
      actorId: source.id, campaignId, systemId: source.systemId, type: "gear", name: "Pouch", data: {},
    }));
    store.save();
    store.flush?.();
    expect((await post(source, "/duplicate", command)).statusCode).toBe(409);
    const revised = await preview(source);
    expect((await post(source, "/duplicate", { ...revised, expectedUpdatedAt: "stale" })).statusCode).toBe(409);
    expect(store.state.actors).toHaveLength(count);
    const member = store.state.members.find((row) => row.userId === other)!;
    current(source).permissions[other] = ["actor.readPrivate"];
    member.role = "assistant_gm";
    const authorized = await preview(source);
    const status = await post(source, "/duplicate", authorized, other, "other-copy");
    expect(status.statusCode, status.body).toBe(201);
    member.role = "player";
    delete current(source).permissions[other];
    expect((await post(source, "/duplicate", authorized, other, "other-copy")).statusCode).toBe(403);
    expect(store.state.actors).toHaveLength(count + 1);
  });
});
