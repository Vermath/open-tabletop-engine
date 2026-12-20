import { createTimestamped, type Actor } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const system = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
const headers = (key: string, userId = "usr_demo_gm") => ({ "x-user-id": userId, "idempotency-key": "mixed:" + key });
const components = [{ amount: 5, damageType: "fire" }, { amount: 4, damageType: "slashing" }];

async function createFighter(store: MemoryStateStore, app: Awaited<ReturnType<typeof buildApp>>, ownerUserId: string, name: string) {
  const added = await app.inject({
    method: "POST", url: system + "/characters", headers: headers("create-" + name),
    payload: { templateId: "fighter", name, ownerUserId },
  });
  expect(added.statusCode, added.body).toBe(200);
  const actor = store.state.actors.find((candidate) => candidate.id === added.json().actor.id)!;
  actor.data.hp = { current: 20, max: 20 };
  return actor;
}

function applyRequest(primary: Actor, preview: {
  preparation: { actorUpdatedAt: Record<string, string>; itemUpdatedAt: Record<string, string>; preparedPreviewKey: string }
}, key: string) {
  return {
    method: "POST" as const, url: system + "/actors/" + primary.id + "/typed-damage/apply", headers: headers(key),
    payload: {
      preparedPreviewKey: preview.preparation.preparedPreviewKey,
      expectedActorUpdatedAt: preview.preparation.actorUpdatedAt, expectedItemUpdatedAt: preview.preparation.itemUpdatedAt,
    },
  };
}

describe("prepared mixed damage", () => {
  it("keeps area saves private and uses the current sheet without spending a turn, changing HP or using resources", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({
        method: "POST", url: system + "/characters", headers: headers("area-mage"),
        payload: { templateId: "wizard", name: "Luna", ownerUserId: "usr_demo_gm" }
      });
      expect(created.statusCode, created.body).toBe(200);
      const actor = store.state.actors.find((item) => item.id === created.json().actor.id)!;
      store.state.combats = [createTimestamped("cmb", {
        campaignId: actor.campaignId, active: true, round: 2, turnIndex: 0,
        combatants: [{ id: "caster", actorId: actor.id, name: actor.name, tokenId: "luna", initiative: 15, defeated: false, conditions: [] }]
      })];
      const before = structuredClone({ actor, combats: store.state.combats, items: store.state.items });
      const save = (key: string, rollId = "save-intelligence", userId?: string, expectedUpdatedAt = actor.updatedAt) => app.inject({
        method: "POST", url: system + "/actors/" + actor.id + "/roll", headers: headers(key, userId),
        payload: { rollId, expectedUpdatedAt, visibility: "gm_only", consumeResources: false, applyEffect: false }
      });
      expect((await save("no-access", "save-intelligence", "usr_demo_player")).statusCode).toBe(403);
      expect((await save("old", "save-intelligence", undefined, "2000-01-01T00:00:00.000Z")).statusCode).toBe(409);
      const first = await save("area-int");
      expect(first.statusCode, first.body).toBe(200);
      const result = first.json();
      expect(result.roll).toMatchObject({ actorId: actor.id, formula: "1d20+5", label: "Intelligence Save", visibility: "gm_only" });
      expect(result.chat).toMatchObject({ visibility: "gm_only", rollId: result.roll.id });
      expect(result.updatedActors).toEqual([]);
      expect(result.rulesMutationId).toBeUndefined();
      expect((await save("area-int")).json().roll).toEqual(result.roll);
      expect({ actor, combats: store.state.combats, items: store.state.items }).toEqual(before);
      expect(store.state.rolls.filter((roll) => roll.actorId === actor.id)).toHaveLength(1);

      actor.data.conditions = [{ id: "paralyzed" }];
      actor.updatedAt = new Date(Date.parse(actor.updatedAt) + 1).toISOString();
      const failed = await save("area-dex", "save-dexterity");
      expect(failed.statusCode, failed.body).toBe(200);
      expect(failed.json().quickRoll.metadata).toMatchObject({ automaticFailure: true });
      expect(failed.json().roll).toMatchObject({ actorId: actor.id, visibility: "gm_only", total: 0, formula: "0" });
      expect(failed.json().rulesMutationId).toBeUndefined();
      for (const url of ["/api/v1/campaigns/camp_demo/rolls", "/api/v1/chat/messages?campaignId=camp_demo"]) {
        const publicFeed = await app.inject({ method: "GET", url, headers: { "x-user-id": "usr_demo_player" } });
        expect(publicFeed.statusCode, publicFeed.body).toBe(200);
        expect(publicFeed.body).not.toContain(result.roll.id);
        expect(publicFeed.body).not.toContain(failed.json().roll.id);
      }
    } finally {
      await app.close();
    }
  }, 30_000);

  it("reviews an active spell, then reapplies the original roll as a total after a separately confirmed failed save", async () => {
    const app = await buildApp({ store: new MemoryStateStore() });
    try {
      const post = async (url: string, key: string, payload: object) => {
        const result = await app.inject({ method: "POST", url, headers: headers(key), payload });
        expect(result.statusCode, result.body).toBe(200);
        return result.json();
      };
      const { actor } = await post(system + "/characters", "mage", { templateId: "wizard", name: "Aria", ownerUserId: "usr_demo_gm" });
      const base = system + "/actors/" + actor.id;
      const learned = await post(base + "/compendium", "spell", { entryId: "dancing-lights", expectedUpdatedAt: actor.updatedAt });
      const cast = await post(base + "/roll", "cast", {
        prepare: true, commit: false, consumeResources: true, rollId: "spell-" + learned.item.id + "-effect", expectedUpdatedAt: learned.actor.updatedAt,
      });
      const committed = await post(base + "/roll", "cast-commit", {
        preparedPreviewKey: cast.preparation.preparedPreviewKey, expectedUpdatedAt: learned.actor.updatedAt,
      });
      expect(committed.actor.data.rulesEngine.concentration.label).toBe("Dancing Lights Effect");
      const blocked = await post(base + "/rules-preview", "roll-damage", {
        operation: "typed-damage", prepare: true, formula: "1d4", damageType: "cold"
      });
      expect(blocked.status).toBe("blocked");
      const total = blocked.batch.targets[0].preview.details.amount;
      expect(blocked.details.concentrationCheck).toMatchObject({ actorId: actor.id, damage: total, dc: 10, passed: false });
      const path = "/api/v1/actors/" + actor.id + "/concentration/end";
      const reason = "Failed DC 10 Constitution save after " + total + " damage";
      const cleanup = await post(path, "cleanup", { prepare: true, reason });
      expect(cleanup.review.changes).toContainEqual(expect.objectContaining({ actorId: actor.id, reason: "ended" }));
      const ended = await post(path, "end", {
        preparedPreviewKey: cleanup.preparation.preparedPreviewKey, reason,
        expectedActorUpdatedAt: cleanup.preparation.revisions.actorUpdatedAt,
        expectedCombatUpdatedAt: cleanup.preparation.revisions.combatUpdatedAt
      });
      expect(ended.actor.data.rulesEngine.concentration).toBeUndefined();
      expect(ended.actor.data.hp).toEqual(actor.data.hp);
      const hit = await post(base + "/rules-preview", "actual", {
        operation: "typed-damage", prepare: true, amount: total, damageType: "cold"
      });
      expect(hit.status).toBe("ready");
      expect(hit.preparation.damageRoll).toBeUndefined();
      const applied = await app.inject(applyRequest(actor, hit, "damage"));
      expect(applied.statusCode, applied.body).toBe(200);
      expect(applied.json().actor.data.hp.current).toBe(actor.data.hp.current - total);
    } finally {
      await app.close();
    }
  }, 30_000);

  it("checks every recipient's current sheet access before replaying damage previews and commits", async () => {
    const store = new MemoryStateStore();
    const player = "usr_demo_player";
    const app = await buildApp({ store });
    try {
      const first = await createFighter(store, app, player, "First");
      const second = await createFighter(store, app, player, "Private second defender");
      const preview = () => app.inject({
        method: "POST", url: system + "/actors/" + first.id + "/rules-preview", headers: headers("two-actors", player),
        payload: { operation: "typed-damage", prepare: true, components, targetActorIds: [second.id] }
      });
      const plan = await preview();
      expect(plan.statusCode, plan.body).toBe(200);
      expect(plan.json().batch.targets).toHaveLength(2);
      const apply = { ...applyRequest(first, plan.json(), "two-actor-hit"), headers: headers("two-actor-hit", player) };
      const hit = await app.inject(apply);
      expect(hit.statusCode, hit.body).toBe(200);
      expect((await app.inject(apply)).headers["idempotency-replayed"]).toBe("true");
      const activeDefender = () => store.state.actors.find((actor) => actor.id === second.id)!;
      const revision = activeDefender().updatedAt;
      activeDefender().ownerUserId = "usr_demo_gm";
      for (const result of [await preview(), await app.inject(apply)]) {
        expect(result.headers["idempotency-replayed"]).toBeUndefined();
        expect(result.statusCode).toBe(403);
        expect(result.body).toContain("actor.readPrivate");
        expect(result.body).not.toContain(second.name);
        expect(result.body).not.toContain("proposedData");
      }
      expect(activeDefender().updatedAt).toBe(revision);
    } finally {
      await app.close();
    }
  });

  it("checks all recipients, previews each defense, applies once to unique actors and undoes the batch", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const a = await createFighter(store, app, "usr_demo_player", "Vale");
      const b = await createFighter(store, app, "usr_demo_gm", "Fox");
      a.data.resistances = ["fire"];
      a.data.temporaryHitPoints = { current: 3, source: "Ward" };
      b.data.immunities = ["slashing"];
      b.data.vulnerabilities = ["fire"];
      const before = structuredClone([a.data, b.data]);
      const preview = (key: string, user?: string) => app.inject({
        method: "POST", url: system + "/actors/" + a.id + "/rules-preview", headers: headers(key, user),
        payload: { operation: "typed-damage", prepare: true, components, targetActorIds: [b.id, a.id] }
      });
      const denied = await preview("no-private", "usr_demo_player");
      expect(denied.statusCode, denied.body).toBe(403);
      expect(denied.body).not.toContain(b.name);
      expect([a.data, b.data]).toEqual(before);
      const first = await preview("first");
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json().batch.targets).toMatchObject([
        { actorId: a.id, preview: { status: "ready", proposedData: { hp: { current: 17 }, temporaryHitPoints: { current: 0, source: "Ward" } },
          details: { totalDamage: 6, absorbedByTemporaryHitPoints: 3, components: [{ adjustedAmount: 2, defense: "resistance" }, { adjustedAmount: 4 }] } } },
        { actorId: b.id, preview: { status: "ready", proposedData: { hp: { current: 10 } }, details: { totalDamage: 10,
          components: [{ adjustedAmount: 10, defense: "vulnerability" }, { adjustedAmount: 0, defense: "immunity" }] } } },
      ]);
      expect([a.data, b.data]).toEqual(before);
      b.updatedAt = new Date(Date.parse(b.updatedAt) + 1).toISOString();
      const stale = await app.inject(applyRequest(a, first.json(), "stale"));
      expect(stale.statusCode, stale.body).toBe(409);
      expect([a.data, b.data]).toEqual(before);

      const next = await preview("fresh");
      const apply = applyRequest(a, next.json(), "apply");
      const hit = await app.inject(apply);
      expect(hit.statusCode, hit.body).toBe(200);
      expect(hit.json().actors.map((actor: Actor) => actor.id)).toEqual([a.id, b.id]);
      expect([a.data.hp, b.data.hp]).toEqual([{ current: 17, max: 20 }, { current: 10, max: 20 }]);
      const replay = await app.inject(apply);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().rulesMutationId).toBe(hit.json().rulesMutationId);
      const undo = hit.json().undo;
      const restored = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/dnd/rules-mutations/" + undo.mutationId + "/undo",
        headers: headers("undo"), payload: { expectedActorUpdatedAt: undo.expectedActorUpdatedAt, expectedItemUpdatedAt: undo.expectedItemUpdatedAt }
      });
      expect(restored.statusCode, restored.body).toBe(200);
      expect([a.data, b.data]).toEqual(before);
    } finally {
      await app.close();
    }
  }, 30_000);

  it("checks the reported save against each recipient and recomputes the same outcome when committing", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const first = await createFighter(store, app, "usr_demo_player", "Singer");
      const second = await createFighter(store, app, "usr_demo_player", "Dancer");
      first.data.resistances = ["fire"];
      for (const actor of [first, second]) actor.data.rulesEngine = {
        concentration: { rollId: "spell-bless", sourceActorId: actor.id, label: "Bless", targetActorIds: [] }
      };
      const before = structuredClone([first.data, second.data]);
      const post = (key: string, fields: object) => app.inject({
        method: "POST", url: system + "/actors/" + first.id + "/rules-preview", headers: headers(key, "usr_demo_player"),
        payload: { operation: "typed-damage", prepare: true, targetActorIds: [second.id], ...fields }
      });
      const a = { actorId: first.id, expectedActorUpdatedAt: first.updatedAt, damage: 6, dc: 10 };
      const b = { actorId: second.id, expectedActorUpdatedAt: second.updatedAt, damage: 9, dc: 10 };
      const base = await post("pending", { components });
      expect(base.statusCode, base.body).toBe(200);
      expect(base.json().status).toBe("blocked");
      expect(base.json().preparation).toBeUndefined();
      expect(base.json().batch.targets).toMatchObject([
        { actorId: first.id, preview: { details: { concentrationCheck: { ...a, passed: false } } } },
        { actorId: second.id, preview: { details: { concentrationCheck: { ...b, passed: false } } } }
      ]);
      const partial = await post("partial", { components, successfulConcentrationSaves: [b] });
      expect(partial.json().status).toBe("blocked");
      expect(partial.json().batch.targets).toMatchObject([
        { preview: { status: "blocked" } }, { preview: { status: "ready", details: { concentrationCheck: { ...b, passed: true } } } }
      ]);
      for (const [index, invalid] of [
        { successfulConcentrationSave: a }, { successfulConcentrationSaves: [a, { ...a, damage: 5 }] },
        { successfulConcentrationSaves: [{ ...a, actorId: "unlisted" }] }, { successfulConcentrationSaves: [{ ...a, damage: -1 }] },
        { successfulConcentrationSaves: [{ ...a, dc: 31 }] }, { successfulConcentrationSaves: [{ ...a, expectedActorUpdatedAt: undefined }] }
      ].entries()) {
        const bad = await post("invalid-" + index, { components, ...invalid });
        expect(bad.statusCode, bad.body).toBe(400);
      }
      const stale = await post("wrong-dc", { components, successfulConcentrationSaves: [{ ...a, dc: 13 }, b] });
      expect(stale.json().blockers).toContainEqual(expect.objectContaining({ code: "rules.concentration_check_changed" }));
      expect(stale.json().preparation).toBeUndefined();
      const prepared = await post("success", { components, successfulConcentrationSaves: [b, a] });
      expect(prepared.json().status).toBe("ready");
      expect([first.data, second.data]).toEqual(before);
      const apply = applyRequest(first, prepared.json(), "commit-saves");
      const response = await app.inject({ ...apply, headers: headers("commit-saves", "usr_demo_player") });
      expect(response.statusCode, response.body).toBe(200);
      const current = [first, second].map(({ id }) => store.state.actors.find((actor) => actor.id === id)!.data);
      expect(current[0]!.hp).toMatchObject({ current: 14 });
      expect(current[1]!.hp).toMatchObject({ current: 11 });
      expect(current.map((entry) => entry.rulesEngine)).toEqual(before.map((entry) => entry.rulesEngine));
      const changed = await post("stale-success", { components, successfulConcentrationSaves: [a, b] });
      expect(changed.json().status).toBe("blocked");
      expect(changed.json().preparation).toBeUndefined();
    } finally {
      await app.close();
    }
  }, 30_000);

  it("preserves automatic loss but blocks orphaned linked effects on preview and recheck", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const source = await createFighter(store, app, "usr_demo_player", "Singer");
      const hidden = await createFighter(store, app, "usr_demo_gm", "Hidden target");
      const rollId = "spell-fear";
      const concentration = { rollId, sourceActorId: source.id, label: "Fear", targetActorIds: [hidden.id] };
      source.data.rulesEngine = { concentration };
      const post = (key: string) => app.inject({
        method: "POST", url: system + "/actors/" + source.id + "/rules-preview", headers: headers(key),
        payload: { operation: "typed-damage", prepare: true, amount: 20, damageType: "cold" }
      });
      const simple = await post("automatic");
      expect(simple.json().status).toBe("ready");
      expect(simple.json().proposedData).not.toHaveProperty("rulesEngine.concentration");
      hidden.data.rulesEngine = { activeEffects: [{ id: "fear", rollId, sourceActorId: source.id, concentration: true }] };
      const stale = await app.inject(applyRequest(source, simple.json(), "linked-after-review"));
      expect(stale.statusCode, stale.body).toBe(409);
      const linked = await post("linked");
      expect(linked.json()).toMatchObject({ status: "blocked", details: { concentrationCleanup: "linked-effects" } });
      expect(linked.json().preparation).toBeUndefined();
      const denied = await app.inject({
        method: "POST", url: "/api/v1/actors/" + source.id + "/concentration/end",
        headers: headers("denied-cleanup", "usr_demo_player"), payload: { prepare: true }
      });
      expect(denied.statusCode, denied.body).toBe(403);
      expect(denied.body).not.toContain(hidden.name);
      expect(denied.body).not.toContain(hidden.id);
      expect(store.state.actors.find((actor) => actor.id === source.id)?.data).toMatchObject({
        rulesEngine: { concentration }, hp: { current: 20 }
      });
    } finally {
      await app.close();
    }
  }, 30_000);

  it("rejects ambiguous, malformed and overlong component lists before a preview can be committed", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const actor = await createFighter(store, app, "usr_demo_gm", "Guard");
      const cases = [
        { targetActorIds: [actor.id, actor.id] },
        { damageType: "fire" }, { amount: 10 }, { formula: "2d6" }, { targetDamages: [{ actorId: actor.id, amount: 4 }] },
        { components: "fire" }, { components: [] }, { components: Array(51).fill(components[0]) },
        { components: [{ amount: 1.5, damageType: "fire" }] }, { components: [{ amount: -1, damageType: "fire" }] },
        { components: [{ amount: 1, damageType: " " }] },
      ];
      const post = (key: string, fields: object) => app.inject({
        method: "POST", url: system + "/actors/" + actor.id + "/rules-preview", headers: headers(key),
        payload: { operation: "typed-damage", prepare: true, components, ...fields }
      });
      for (const [index, fields] of cases.entries()) {
        const bad = await post("bad-" + index, fields);
        expect(bad.statusCode, bad.body).toBe(400);
      }
      const blocked = await post("unsupported", { components: [{ amount: 1, damageType: "unknown" }] });
      expect(blocked.statusCode, blocked.body).toBe(200);
      expect(blocked.json().status).toBe("blocked");
      expect(blocked.json().blockers).toContainEqual(expect.objectContaining({ code: "rules.damage_type_unsupported" }));
      expect(actor.data.hp).toEqual({ current: 20, max: 20 });
    } finally {
      await app.close();
    }
  }, 30_000);
});
