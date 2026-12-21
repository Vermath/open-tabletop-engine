import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DndHomebrewInput, DndHomebrewPreview, DndHomebrewReceipt } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, seedState, type Item } from "@open-tabletop/core";
import { buildApp } from "./app.js";
import { inventoryEventForUser } from "./campaign-record-access.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const other = "usr_other";
const campaignId = "camp_demo";
const base = "/api/v1/campaigns/" + campaignId;
const library = base + "/dnd/custom-content";
const preview = library + "/characters/preview";
const apply = library + "/characters/apply";
const system = base + "/systems/dnd-5e-srd";
const sheet = (id: string) => system + "/actors/" + id;
const target = {
  mode: "create" as const, name: "Neva", ownerUserId: player, classSkills: ["nature", "perception"],
  standardArrayAssignment: { strength: 8, dexterity: 14, constitution: 13, intelligence: 10, wisdom: 15, charisma: 12 },
};
const keeper = {
  hitDie: "d8", primaryAbilities: ["wisdom"], savingThrows: ["wisdom", "dexterity"], skillChoiceCount: 2,
  skillProficiencies: ["Nature", "Perception", "Athletics"], spellcastingProgression: "full",
  features: [{ level: 1, name: "Dawn watch", description: "See in mist" }, { level: 2, name: "Still pools", description: "Read currents" }],
  multiclassPrerequisites: [{ ability: "wisdom", minimum: 13 }],
};
const spell = {
  level: 1, classes: ["Lockkeeper"], school: "evocation", castingTime: "1 action", range: "60 ft", duration: "Instantaneous",
  components: { verbal: true }, attackType: "ranged", damageFormula: "2d6", damageType: "cold",
};
const bow = {
  category: "weapon", weaponKind: "ranged", weaponCategory: "simple", costGp: 2, weightLb: 1, damageFormula: "1d6", damageType: "piercing",
};
let app: Awaited<ReturnType<typeof buildApp>>;
let store: StateStore;
const campaign = () => store.state.campaigns.find((row) => row.id === campaignId)!;
const character = (id: string) => store.state.actors.find((row) => row.id === id)!;
const owned = (id: string) => store.state.items.filter((row) => row.actorId === id);
const get = (url: string, user = player) => app.inject({ url, headers: { "x-user-id": user } });
const post = (url: string, payload: object, user = gm, key: string = randomUUID(), method: "POST" | "DELETE" | "PATCH" = "POST") =>
  app.inject({ method, url, payload, headers: { "x-user-id": user, "idempotency-key": key } });

async function source(kind: string, name: string, data: object) {
  const response = await post(library, {
    kind, name, summary: "Campaign only", sourceName: "River club", sourceVersion: "1", contentVersion: "3",
    license: { usage: "private_home_game", name: "Private" }, data: { description: "Description", ...data }, expectedUpdatedAt: campaign().updatedAt,
  });
  expect(response.statusCode, response.body).toBe(201);
  const { item } = response.json<{ item: Item }>();
  return { itemId: item.id, updatedAt: item.updatedAt };
}
async function review(input: DndHomebrewInput) {
  const response = await post(preview, input);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers["cache-control"]).toContain("no-store");
  return response.json<DndHomebrewPreview>();
}
async function commit(input: DndHomebrewInput, hash?: string) {
  const payload = { ...input, reviewHash: hash ?? (await review(input)).reviewHash };
  const key = randomUUID();
  const response = await post(apply, payload, gm, key);
  expect(response.statusCode, response.body).toBe(200);
  const retry = await post(apply, payload, gm, key);
  expect(retry.headers["idempotency-replayed"]).toBe("true");
  expect(retry.json()).toEqual(response.json());
  return response.json<DndHomebrewReceipt>();
}

beforeEach(async () => {
  const state = seedState();
  state.users.push(createTimestamped("usr", { id: other, displayName: "Another player" }));
  state.members.push(createTimestamped("mem", { campaignId, userId: other, role: "player" }));
  state.organizationMembers.push(createTimestamped("om", { organizationId: "org_demo", userId: other, role: "member" }));
  store = new MemoryStateStore(state);
  app = await buildApp({ store, rateLimit: { enabled: false } });
});

afterEach(async () => { await app.close(); });

describe("campaign homebrew on a character", () => {
  it("keeps builder originals private across reads, search, events and direct edits while sharing real equipment with its owner", async () => {
    const entry = await source("class", "Lockkeeper", keeper);
    const weapon = await source("item", "Reedbow", bow);
    const item = store.state.items.find((row) => row.id === weapon.itemId)!;
    const path = "/api/v1/items/" + item.id;
    const ordinary: Item = createTimestamped("itm", {
      campaignId, systemId: item.systemId, type: "item", name: "Public chalk", data: { category: "gear" },
    });
    store.state.items.push(ordinary);
    for (const url of [base + "/items", base + "/snapshot", base + "/search?q=reedb", system + "/compendium?q=reedb"]) {
      const visible = await get(url);
      expect(visible.statusCode, visible.body.slice(0, 100)).toBe(200);
      expect(visible.body).not.toContain("Reedbow");
      expect((await get(url, gm)).body).toContain("Reedbow");
    }
    expect((await get(base + "/items")).body).toContain("Public chalk");
    expect((await get(path)).statusCode).toBe(404);
    expect((await post(path, { name: "Stolen", expectedUpdatedAt: item.updatedAt }, player, randomUUID(), "PATCH")).statusCode).toBe(404);
    expect((await post(path + "?expectedUpdatedAt=" + encodeURIComponent(item.updatedAt), {}, player, randomUUID(), "DELETE")).statusCode).toBe(404);
    const event = createEvent({ campaignId, type: "item.created", targetId: item.id, actorUserId: gm, payload: item });
    expect(inventoryEventForUser(store, player, event)).toBeUndefined();
    expect(inventoryEventForUser(store, gm, event)?.payload).toEqual(item);

    const input = { target, entries: [entry, weapon], expectedUpdatedAt: campaign().updatedAt };
    const count = store.state.actors.length;
    const result = await review(input);
    expect(result).toMatchObject({
      name: target.name, className: "Lockkeeper", level: 1, hitDie: "d8", maxHp: 9,
      skills: ["nature", "perception"], saves: ["wisdom", "dexterity"], features: ["Dawn watch"],
      rolls: [{ label: "Reedbow Attack", formula: "1d20+4" }, { label: "Reedbow Damage", formula: "1d6+2" }],
    });
    expect(store.state.actors.length).toBe(count);
    expect(campaign().updatedAt).toBe(input.expectedUpdatedAt);
    const receipt = await commit(input, result.reviewHash);
    const hero = character(receipt.actorId);
    expect(receipt).toEqual({ actorId: hero.id, updatedAt: hero.updatedAt, campaignUpdatedAt: campaign().updatedAt, itemCount: 1 });
    expect(receipt.campaignUpdatedAt > input.expectedUpdatedAt).toBe(true);
    expect(hero.ownerUserId).toBe(player);
    expect(store.state.actors.length).toBe(count + 1);
    expect(owned(hero.id)).toHaveLength(1);
    const copy = owned(hero.id)[0]!;
    expect(copy.data).toMatchObject({ damage: "1d6", compendiumId: "campaign-item:" + weapon.itemId });
    expect((await get(base + "/items")).json().filter((row: Item) => row.name === "Reedbow")).toEqual([copy]);
    expect((await get(path)).statusCode).toBe(404);
    expect((await get(base + "/snapshot", other)).body).not.toMatch(/Reedbow|Dawn watch/);
    expect((await get(sheet(hero.id) + "/sheet")).body).toContain("Reedbow Attack");
    expect((await get(sheet(hero.id) + "/sheet", other)).statusCode).toBe(403);
    const altered = await post("/api/v1/actors/" + hero.id, {
      data: { ...hero.data, dnd5eCustomClasses: [] }, expectedUpdatedAt: hero.updatedAt,
    }, player, randomUUID(), "PATCH");
    expect(altered.statusCode).toBe(409);
    expect(altered.json()).toMatchObject({ code: "rules_managed_patch_requires_review", managedRoots: ["dnd5eCustomClasses"] });
  });

  it("rejects unsupported input and binds the confirmation to current source, owner, inventory and actor revisions", async () => {
    const entry = await source("class", "Lockkeeper", keeper);
    const input = { target, entries: [entry], expectedUpdatedAt: campaign().updatedAt };
    const { reviewHash } = await review(input);
    const payload = { ...input, reviewHash };
    expect((await post(preview, input, player)).statusCode).toBe(403);
    expect((await post(apply, payload, player)).statusCode).toBe(403);
    expect((await post(apply, payload, gm, "")).statusCode).toBe(400);
    expect((await post(apply, input)).statusCode).toBe(400);
    expect((await post(preview, { ...input, commands: [] })).statusCode).toBe(400);
    expect((await post(preview, { ...input, target: { ...target, ownerUserId: "unknown" } })).statusCode).toBe(400);
    expect((await post(preview, { ...input, entries: [entry, entry] })).statusCode).toBe(400);
    expect((await post(apply, { ...payload, target: { ...target, ownerUserId: gm } })).statusCode).toBe(409);
    expect((await post(apply, { ...payload, entries: [{ ...entry, updatedAt: "2000-01-01T00:00:00Z" }] })).json()).toMatchObject({
      code: "stale_write", resourceId: entry.itemId,
    });
    expect((await post(apply, { ...payload, expectedUpdatedAt: "2000-01-01T00:00:00Z" })).statusCode).toBe(409);
    expect(store.state.actors.some((row) => row.name === target.name)).toBe(false);

    const { actorId } = await commit(input, reviewHash);
    const grant = { mode: "grant" as const, actorId };
    const newSpell = await source("spell", "Cold ripple", spell);
    const weapon = await source("item", "Reedbow", bow);
    const initial = { target: grant, entries: [newSpell], expectedUpdatedAt: character(actorId).updatedAt };
    const earlier = await review(initial);
    const receipt = await commit({ ...initial, entries: [weapon] });
    expect(receipt.updatedAt > initial.expectedUpdatedAt).toBe(true);
    expect((await post(apply, { ...initial, reviewHash: earlier.reviewHash })).json()).toMatchObject({ code: "stale_write", resourceId: actorId });
    const current = { ...initial, expectedUpdatedAt: receipt.updatedAt };
    const revised = await review(current);
    owned(actorId)[0]!.name = "Revised bow";
    expect((await post(apply, { ...current, reviewHash: revised.reviewHash })).statusCode).toBe(409);
    expect(owned(actorId)).toHaveLength(1);
    const applied = await commit(current);
    expect(owned(actorId)).toContainEqual(expect.objectContaining({
      name: "Cold ripple", data: expect.objectContaining({ spellcastingAbility: "wisdom", prepared: true, alwaysPrepared: true }),
    }));
    expect((await post(preview, { ...current, expectedUpdatedAt: applied.updatedAt })).statusCode).toBe(400);
    expect(store.state.auditLogs.filter((row) => row.action === "dnd.homebrew.grant")).toHaveLength(2);
  });

  it("runs a granted feature as the player and spends the right spell slot once through the normal action preview", async () => {
    const feature = { name: "River song", description: "Read the current", roll: { formula: "2d6+1", timing: "bonus", effect: "roll" } };
    const entry = await source("class", "Lockkeeper", { ...keeper, features: [{ ...feature, level: 1 }] });
    const magic = await source("spell", "Cold ripple", spell);
    const input = { target, entries: [entry, magic], expectedUpdatedAt: campaign().updatedAt };
    const result = await review(input);
    expect(result.rolls).toContainEqual({ label: "River song", formula: "2d6+1" });
    const { actorId } = await commit(input, result.reviewHash);
    const sourceId = "homebrew-campaign-item:" + entry.itemId + "-0-roll";
    const castId = "spell-" + owned(actorId)[0]!.id + "-attack";
    const route = sheet(actorId) + "/roll";
    const overview = await get(sheet(actorId) + "/sheet");
    expect(overview.json().quickRolls).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: sourceId, formula: "2d6+1" }),
      expect.objectContaining({ id: castId, formula: "1d20+4" }),
    ]));
    for (const rollId of [sourceId, castId]) {
      const expectedUpdatedAt = character(actorId).updatedAt;
      const preparedPreviewKey = randomUUID();
      const prepared = await post(route, { rollId, prepare: true, consumeResources: true, commit: false }, player, preparedPreviewKey);
      expect(prepared.statusCode, prepared.body).toBe(200);
      const isFeature = rollId === sourceId;
      expect(prepared.json().resolution.action.kind).toBe(isFeature ? "bonusAction" : "action");
      expect(character(actorId).updatedAt).toBe(expectedUpdatedAt);
      const key = randomUUID();
      const payload = { expectedUpdatedAt, preparedPreviewKey };
      const committed = await post(route, payload, player, key);
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json().roll.formula).toBe(isFeature ? "2d6+1" : "1d20+4");
      expect((await post(route, payload, player, key)).headers["idempotency-replayed"]).toBe("true");
      expect(character(actorId).data.spellSlots).toMatchObject({ level1: { current: isFeature ? 2 : 1, max: 2 } });
    }
  });

  it("keeps the pinned progression after deleting the source and restarting SQLite, including player advancement", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-homebrew-"));
    const file = join(dir, "campaign.sqlite");
    let host = new SqliteStateStore(file);
    try {
      await app.close();
      store = host;
      app = await buildApp({ store });
      const entry = await source("class", "Lockkeeper", keeper);
      const subclass = await source("subclass", "Ninth Lock", {
        parentClass: "Lockkeeper", selectionLevel: 3, features: [{ level: 3, name: "Last gate", description: "Call a flood" }],
      });
      const { actorId } = await commit({ target, entries: [entry], expectedUpdatedAt: campaign().updatedAt });
      await commit({ target: { mode: "grant", actorId }, entries: [subclass], expectedUpdatedAt: character(actorId).updatedAt });
      for (const { itemId, updatedAt } of [entry, subclass]) {
        expect((await post(library + "/" + itemId, { expectedUpdatedAt: updatedAt }, gm, randomUUID(), "DELETE")).statusCode).toBe(200);
      }
      await app.close();
      host.close();
      store = host = new SqliteStateStore(file);
      app = await buildApp({ store });
      expect((await get(library, gm)).body).not.toContain("Lockkeeper");
      expect(character(actorId).data).toMatchObject({
        dnd5eCustomClasses: [{ name: "Lockkeeper", provenance: { contentVersion: "3" } }],
        dnd5eCustomSubclasses: [{ name: "Ninth Lock" }],
      });
      for (const level of [2, 3]) {
        const preparedPreviewKey = randomUUID();
        const check = await post(sheet(actorId) + "/rules-preview", {
          operation: "advancement", prepare: true, optionId: "level-up", hitPointMode: "fixed",
          ...(level === 3 ? { subclassId: "campaign-item:" + subclass.itemId } : {}),
        }, player, preparedPreviewKey);
        expect(check.statusCode, check.body).toBe(200);
        expect(check.json().status, JSON.stringify(check.json().blockers)).toBe("ready");
        const advance = await post(sheet(actorId) + "/advance", {
          preparedPreviewKey, expectedUpdatedAt: character(actorId).updatedAt,
        }, player);
        expect(advance.statusCode, advance.body).toBe(200);
      }
      expect(character(actorId).data).toMatchObject({
        level: 3, subclass: "Ninth Lock", features: ["Dawn watch", "Still pools", "Ninth Lock", "Last gate"], spellSlots: { level2: { max: 2 } },
      });
    } finally {
      host.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
