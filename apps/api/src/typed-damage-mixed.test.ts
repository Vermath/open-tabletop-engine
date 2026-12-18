import type { Actor } from "@open-tabletop/core";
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
