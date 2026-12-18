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
  app = await buildApp({ store });
});
afterEach(async () => { await app?.close(); });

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
