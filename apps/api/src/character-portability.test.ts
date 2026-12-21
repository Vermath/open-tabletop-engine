import type { CharacterExport, CharacterImportPreview } from "@open-tabletop/api-contracts";
import { createTimestamped, projectCharacterDraft } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const other = { "x-user-id": "usr_other_player" };
const systemUrl = (systemId: string) => `/api/v1/campaigns/camp_demo/systems/${systemId}`;
const pcs = [
  { id: "dnd-5e-srd", data: { class: "Wizard", level: 1, xp: 145, feats: ["Alert"], attributes: { dexterity: 14 }, spellbook: ["Fire Bolt", "Magic Missile"], preparedSpells: ["Magic Missile"] }, item: "dagger", condition: "prone" },
  { id: "generic-fantasy", data: { class: "Mender", level: 3, resources: { focus: { current: 1, max: 3 } } }, item: "longsword", condition: "blessed" },
  { id: "stellar-frontiers", data: { background: "Pilot", rank: 4, aptitudes: { pilot: 4 } }, item: "laser-carbine", condition: "locked-in" },
  { id: "mystic-noir", data: { archetype: "Archivist", rank: 3, skills: { occult: 4 } }, item: "case-notebook", condition: "focused" },
];
let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeEach(async () => {
  store = new MemoryStateStore();
  store.state.users.push(createTimestamped("usr", { id: "usr_other_player", displayName: "Other player" }));
  store.state.organizationMembers.push(createTimestamped("om", { organizationId: "org_demo", userId: "usr_other_player", role: "member" }));
  store.state.members.push(createTimestamped("mem", { campaignId: "camp_demo", userId: "usr_other_player", role: "player" }));
  store.save();
  store.flush();
  app = await buildApp({ store });
});
afterEach(async () => { await app?.close(); });

describe("checking an unconfirmed character creation", () => {
  const url = systemUrl("dnd-5e-srd") + "/characters";
  const payload = { templateId: "fighter", ownerUserId: "usr_demo_player", name: "Alder" };
  const headers = { ...gm, "idempotency-key": "create:18e174df-b26b-40d3-83cf-581b380e8354" };
  const check = { ...headers, "x-otte-replay-only": "1" };
  const original = { method: "POST" as const, url, payload, headers };
  const gameState = () => {
    const state = structuredClone(store.state);
    state.auditLogs = state.auditLogs.filter((entry) => entry.action !== "auth.legacyUserHeader");
    return state;
  };

  it("recognizes the original after edits and ledger rotation without granting items twice", async () => {
    const initial = await app.inject(original);
    expect(initial.statusCode, initial.body).toBe(200);
    const actor = store.state.actors.find((record) => record.id === initial.json().actor.id)!;
    expect(actor.id).not.toContain(headers["idempotency-key"]);
    const count = store.state.items.length;
    actor.name = "The Warden";
    for (const rotated of [false, true]) {
      if (rotated) store.state.idempotencyRecords = [];
      store.save();
      store.flush();
      const before = gameState();
      const verified = await app.inject({ ...original, headers: check });
      expect(verified.statusCode, verified.body).toBe(200);
      expect(verified.headers["idempotency-replayed"]).toBe("true");
      expect(verified.json().actor).toMatchObject({ id: actor.id, name: actor.name });
      expect(gameState()).toEqual(before);
      const different = await app.inject({ ...original, headers: check, payload: { ...payload, name: "Someone else" } });
      expect(different.statusCode).toBe(409);
      const denied = await app.inject({ ...original, headers: { ...check, ...player } });
      expect(denied.statusCode).toBe(403);
      expect(denied.body).not.toContain(actor.name);
    }
    const same = await app.inject(original);
    expect(same.json().actor.id).toBe(actor.id);
    expect(store.state.items).toHaveLength(count);
    expect(store.state.actors.filter((record) => record.id === actor.id)).toHaveLength(1);
  });

  it("cannot create on a missing receipt or bring a deleted character back", async () => {
    const missing = await app.inject({ ...original, headers: check });
    expect(missing.statusCode).toBe(409);
    expect(store.state.actors.some((actor) => actor.name === payload.name)).toBe(false);
    const created = await app.inject(original);
    expect(created.statusCode).toBe(200);
    const actorId = created.json().actor.id;
    store.state.actors = store.state.actors.filter((actor) => actor.id !== actorId);
    store.state.items = store.state.items.filter((item) => item.actorId !== actorId);
    store.save();
    store.flush();
    const deleted = await app.inject({ ...original, headers: check });
    expect(deleted.statusCode).toBe(409);
    expect(deleted.body).not.toContain(payload.name);
    expect(store.state.actors.some((actor) => actor.id === actorId)).toBe(false);
  });

  it("rejects ambiguous recovery headers and unsupported operations before changing state", async () => {
    const before = gameState();
    const invalid = await app.inject({ ...original, headers: { ...headers, "x-otte-replay-only": "true" } });
    expect(invalid.statusCode).toBe(400);
    const unsupported = await app.inject({ method: "POST", url: "/api/v1/chat/messages", headers: check,
      payload: { campaignId: "camp_demo", body: "This check must never post." } });
    expect(unsupported.statusCode).toBe(400);
    expect(gameState()).toEqual(before);
  });
});

describe("portable characters", () => {
  it("rehearses the normalized sheet without writes, including override differences and skipped entries", async () => {
    const url = systemUrl("dnd-5e-srd") + "/characters/import";
    const payload = {
      name: "Lumen",
      data: { class: "Fighter", level: 25, hp: { current: 18, max: 10 }, attributes: { dexterity: 14 }, armorClassIntent: { reason: "NEVER_SHARE" } },
      calculated: { armorClass: 20, proficiencyBonus: 9 }, items: [{ entryId: "unknown-item", quantity: 1 }], conditions: []
    };
    const before = structuredClone(store.state);
    const response = await app.inject({ method: "POST", url: url + "/preview", headers: { ...player, "idempotency-key": "ignored-preview" }, payload });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    const preview = response.json<CharacterImportPreview>();
    expect(preview.fields).toEqual(expect.arrayContaining([
      { label: "Armor Class", source: "20", result: "12" },
      { label: "Level", source: "25", result: "20" },
      { label: "Hit points · Current", source: "18", result: "10" },
      { label: "Proficiency bonus", source: "9", result: "6" }
    ]));
    expect(preview.warnings).toContain("Unknown compendium entry skipped: unknown-item");
    expect(response.body).not.toContain("NEVER_SHARE");
    expect(store.state.auditLogs.every((log) => log.action === "auth.legacyUserHeader")).toBe(true);
    expect({ ...store.state, auditLogs: [] }).toEqual(before);
    const input = { ...payload, reviewHash: preview.reviewHash, ownerUserId: "usr_demo_player" };
    const denied = await app.inject({ method: "POST", url, headers: { ...player, "idempotency-key": "player-import" }, payload: input });
    expect(denied.statusCode).toBe(403);
    const tampered = await app.inject({ method: "POST", url, headers: { ...gm, "idempotency-key": "tampered-import" }, payload: { ...input, name: "Another" } });
    expect(tampered.statusCode, tampered.body).toBe(409);
    const missingOwner = await app.inject({ method: "POST", url, headers: { ...gm, "idempotency-key": "bad-owner" }, payload: { ...input, ownerUserId: "missing" } });
    expect(missingOwner.statusCode).toBe(400);
    expect(store.state.actors).toHaveLength(before.actors.length);
    const headers = { ...gm, "idempotency-key": "confirmed-character" };
    const created = await app.inject({ method: "POST", url, headers, payload: input });
    expect(created.statusCode, created.body).toBe(200);
    expect(created.json().sheet.data).toMatchObject({ armorClass: 12, level: 20, proficiencyBonus: 6 });
    expect(created.body).not.toContain("NEVER_SHARE");
    expect(store.state.calculationOverrides).toEqual(before.calculationOverrides);
    const retry = await app.inject({ method: "POST", url, headers, payload: input });
    expect(retry.statusCode, retry.body).toBe(200);
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json().actor.id).toBe(created.json().actor.id);
    expect(store.state.actors).toHaveLength(before.actors.length + 1);
  });

  it.each(pcs)("round trips $id through preview, commit, owner export and a fresh preview", async ({ id, data, item, condition }) => {
    const url = systemUrl(id) + "/characters/import";
    const payload = { name: "Rael", data, items: [{ entryId: item, quantity: 2, equipped: true }], conditions: [condition], calculated: {} };
    const rehearsal = await app.inject({ method: "POST", url: url + "/preview", headers: player, payload });
    expect(rehearsal.statusCode, rehearsal.body).toBe(200);
    const preview = rehearsal.json<CharacterImportPreview>();
    expect(preview.file.items).toContainEqual({ entryId: item, quantity: 2, equipped: true });
    expect(preview.file.conditions).toEqual([condition]);
    const committed = await app.inject({
      method: "POST", url, headers: { ...gm, "idempotency-key": "round-trip-" + id },
      payload: { ...payload, reviewHash: preview.reviewHash, ownerUserId: "usr_demo_player" }
    });
    expect(committed.statusCode, committed.body).toBe(200);
    const actorId = committed.json().actor.id;
    const fileUrl = systemUrl(id) + "/actors/" + actorId + "/character-export";
    const exported = await app.inject({ method: "GET", url: fileUrl, headers: player });
    expect(exported.statusCode, exported.body).toBe(200);
    expect(exported.headers["cache-control"]).toContain("no-store");
    const file = exported.json<CharacterExport>().file;
    expect(file).toEqual(preview.file);
    expect(file).toMatchObject({ version: 1, format: "open-tabletop.character", systemId: id });
    const second = await app.inject({ method: "POST", url: url + "/preview", headers: other, payload: projectCharacterDraft(file, id).draft });
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json().file).toEqual(file);
    expect(second.json<CharacterImportPreview>().fields.filter((row) => row.source && row.source !== row.result)).toEqual([]);
    if (id === "dnd-5e-srd") {
      expect(committed.json().sheet.spells).toHaveLength(2);
      expect(committed.json().sheet.data).toMatchObject({ xp: 145, feats: ["Alert"] });
      expect(file.data).toMatchObject({ xp: 145, feats: ["Alert"] });
    }
  });

  it("requires private actor access and omits custom records and system or campaign secrets", async () => {
    const actor = store.state.actors.find((item) => item.id === "act_valen")!;
    const url = systemUrl(actor.systemId) + "/actors/" + actor.id + "/character-export";
    actor.data.notes = "PRIVATE_NOTES";
    actor.data.resources = { focus: { current: 3, max: 6, description: "PRIVATE_TEXT" } };
    actor.data.conditions = [{ id: "PRIVATE_CONDITION" }];
    actor.permissions["PRIVATE_USER"] = ["actor.readPrivate"];
    store.state.items.push(createTimestamped("itm", {
      campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id,
      name: "PRIVATE_ITEM", type: "weapon", data: { compendiumId: "PRIVATE_CUSTOM", description: "PRIVATE_DESCRIPTION" }
    }));
    expect((await app.inject({ url, headers: other })).statusCode).toBe(403);
    expect((await app.inject({ url: url.replace("dnd-5e-srd", "generic-fantasy"), headers: gm })).statusCode).toBe(404);
    const exported = await app.inject({ url, headers: player });
    expect(exported.statusCode, exported.body).toBe(200);
    expect(exported.body).not.toMatch(/PRIVATE_|act_valen|camp_demo|usr_demo_player|ownerUserId|permissions|updatedAt/);
    expect(exported.json().file.data.resources.focus).toEqual({ current: 3, max: 6 });
    expect(exported.json().warnings).toContainEqual(expect.stringContaining("item"));
    actor.permissions["usr_other_player"] = ["actor.readPrivate"];
    expect((await app.inject({ url, headers: other })).statusCode).toBe(200);
  });
});

describe("carrying an advanced SRD sheet to a new table", () => {
  const url = systemUrl("dnd-5e-srd") + "/characters/import";
  async function importFile(fileInput: object, key: string) {
    const input = projectCharacterDraft(fileInput, "dnd-5e-srd").draft;
    const response = await app.inject({ method: "POST", url: url + "/preview", headers: player, payload: input });
    expect(response.statusCode, response.body).toBe(200);
    const preview = response.json<CharacterImportPreview>();
    const committed = await app.inject({
      method: "POST", url, headers: { ...gm, "idempotency-key": key },
      payload: { ...input, reviewHash: preview.reviewHash, ownerUserId: "usr_demo_player" },
    });
    expect(committed.statusCode, committed.body).toBe(200);
    const actorId = committed.json().actor.id;
    const exported = await app.inject({
      method: "GET", headers: player, url: systemUrl("dnd-5e-srd") + "/actors/" + actorId + "/character-export",
    });
    expect(exported.statusCode, exported.body).toBe(200);
    const { file } = exported.json<CharacterExport>();
    expect(file).toEqual(preview.file);
    expect(JSON.stringify(file)).not.toMatch(/camp_demo|usr_demo|itm_|PRIVATE/);
    return { preview, file, actor: store.state.actors.find((row) => row.id === actorId)!, items: store.state.items.filter((row) => row.actorId === actorId) };
  }

  it("rebuilds advancement and linked inventory across catalog filtering without granting total-level features", async () => {
    const classes = [{ className: "Fighter", level: 3 }, { className: "Warlock", level: 2 }];
    const input = { name: "Tala", data: {
      class: "Fighter", level: 5, classes, subclasses: { Fighter: "champion" },
      hp: { current: 26, max: 37 }, hitDice: { current: 3, max: 5, size: "d10" },
      hitDicePools: [{ className: "Fighter", current: 3 }, { className: "Warlock", current: 0 }],
      pactSlots: { level1: { current: 1, max: 2 } }, weaponMasteriesByClass: { Fighter: ["longsword", "longbow", "dagger"] },
      armorTraining: ["shield"], weaponProficiencies: ["martial"], notes: "PRIVATE",
    }, items: [
      { entryId: "unlisted-spare" }, { entryId: "shortbow", ammunitionIndex: 3 },
      { entryId: "arrows", quantity: 8 }, { entryId: "arrows", quantity: 4, parentIndex: 4, ammunitionSpent: 3 },
      { entryId: "quiver" },
    ] };
    const { actor, items, file, preview } = await importFile(input, "fighter-warlock");
    expect(actor.data).toMatchObject({
      classes, subclasses: { Fighter: "champion" }, subclass: "Champion",
      armorTraining: ["shield"], weaponProficiencies: ["martial"],
      hitDicePools: [{ className: "Fighter", current: 3, size: "d10" }, { className: "Warlock", current: 0, size: "d8" }],
      pactSlots: { level1: { current: 1, max: 2, recovery: "short" } }, spellSlots: {},
    });
    expect(actor.data.features).not.toContain("Extra Attack");
    expect(actor.data.weaponMasteries).toHaveLength(3);
    expect(items).toHaveLength(4);
    expect(items[0]!.data.dnd5eInventory).toMatchObject({ ammunitionSourceItemId: items[2]!.id });
    expect(items[2]!.data.dnd5eInventory).toMatchObject({ parentItemId: items[3]!.id, quantity: 4 });
    expect(items[2]!.data.dnd5eInventory).not.toHaveProperty("ammunitionSpent");
    expect(file.items[0]).toMatchObject({ ammunitionIndex: 2 });
    expect(file.items[2]).toMatchObject({ parentIndex: 3 });
    expect(preview.fields.find(({ label }) => label === "Classes")?.result).toBe("Fighter 3, Warlock 2");
    const second = await importFile(file, "fighter-warlock-next");
    expect(second.file).toEqual(file);
    expect(second.items[0]!.data.dnd5eInventory).toMatchObject({ ammunitionSourceItemId: second.items[2]!.id });
    expect(second.items[2]!.id).not.toBe(items[2]!.id);
  });

  it("keeps each class's spell source, preparation and spent slots when the same spell appears twice", async () => {
    const input = { name: "Tavi", data: {
      class: "Bard", level: 2, classes: [{ className: "Bard", level: 1 }, { className: "Wizard", level: 1 }],
      spellSlots: { level1: { current: 1, max: 3 } }, spellcasting: { freeCasts: ["PRIVATE"] },
    }, items: [
      { entryId: "sleep", spellcastingClass: "Bard", prepared: true, alwaysPrepared: true, freeCastResource: "PRIVATE" },
      { entryId: "sleep", spellcastingClass: "Wizard", prepared: false },
      { entryId: "fire-bolt", spellcastingClass: "Wizard", prepared: true },
    ] };
    const { actor, items, file } = await importFile(input, "spell-sources");
    expect(items.map((row) => row.data)).toMatchObject([
      { spellcastingClass: "Bard", spellcastingAbility: "charisma", prepared: true, alwaysPrepared: false },
      { spellcastingClass: "Wizard", spellcastingAbility: "intelligence", prepared: false, inSpellbook: true },
      { spellcastingClass: "Wizard", cantrip: true, spellSources: [{ kind: "class", selection: "cantrip" }] },
    ]);
    expect(actor.data).toMatchObject({
      spellSlots: { level1: { current: 1, max: 3 } },
      spellcasting: { preparedSpellsByClass: { Bard: ["sleep"], Wizard: [] }, spellbookSpells: ["sleep"] },
    });
    expect((await importFile(file, "spell-sources-next")).file).toEqual(file);
  });
});
