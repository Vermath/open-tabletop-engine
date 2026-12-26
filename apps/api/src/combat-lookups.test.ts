import type { CombatAction } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { combatRecordLookup, combatStartInventory } from "./combat-lookups.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const stamp = "2026-01-01T00:00:00.000Z";
const earlier = "2025-01-01T00:00:00.000Z";

function roster() {
  const store = new MemoryStateStore();
  const base = { createdAt: stamp, updatedAt: stamp, campaignId, systemId: "generic-fantasy" };
  const actors = Array.from({ length: 24 }, (_, index) => ({
    ...base, id: "actor" + index, type: "npc" as const, ownerUserId: gm, name: "NPC " + index,
    data: { hp: { current: 8, max: 10 } }, permissions: {},
  }));
  const items = actors.map((actor, index) => ({
    ...base, id: "gear" + index, name: "Gear " + index, type: "item", actorId: actor.id, data: { quantity: 2 },
  }));
  store.state.actors = actors.slice();
  store.state.items = items.slice();
  return { store, actors, items, base };
}

it("uses the first matching ID within the phase scope and observes replacement objects in the next phase", () => {
  const { store, actors, items } = roster();
  const rows = store.state.actors;
  const first = actors[0]!;
  rows.unshift({ ...first, campaignId: "other" });
  rows.push({ ...first });
  for (const count of [1, 24]) {
    expect(combatRecordLookup(rows, count, (row) => row.campaignId === campaignId)(first.id)).toBe(first);
    expect(combatRecordLookup(rows, count)(first.id)).toBe(rows[0]);
  }
  rows[0] = { ...first, updatedAt: earlier };
  expect(combatRecordLookup(rows, 24)(first.id)).toBe(rows[0]);
  const last = { ...items[0]!, id: "spare" };
  store.state.items.unshift({ ...last, campaignId: "other" });
  store.state.items.push(last);
  for (const count of [1, 24]) expect(combatStartInventory(store, campaignId, count)(first)).toEqual([items[0], last]);
});

it("checks every pending update before applying a reordered batch and records the original revision scope", async () => {
  const { store, actors, items, base } = roster();
  const ordered = actors.slice().reverse();
  const source = ordered[0]!;
  const action: CombatAction = {
    ...base, id: "pending", combatId: "battle", actorId: source.id, actorName: source.name,
    requestedByUserId: gm, status: "pending_gm", actionLabel: "Batch", rollId: "batch", rolls: [],
    applyEffect: true, consumeResources: true, preparedPreviewKey: "reviewed", expectedCombatUpdatedAt: stamp,
    targetActorIds: ordered.map((actor) => actor.id),
    actorUpdates: ordered.map((actor) => ({ actorId: actor.id, before: actor.data, after: { hp: { current: 5, max: 10 } } })),
    itemUpdates: items.map((item) => ({ itemId: item.id, before: item.data, after: { quantity: 1 } })),
    expectedActorUpdatedAt: Object.fromEntries(actors.map(({ id }) => [id, stamp])),
    expectedItemUpdatedAt: Object.fromEntries(items.map(({ id }) => [id, stamp])),
  };
  store.state.combats = [{ ...base, id: action.combatId, round: 1, turnIndex: 0, active: true, combatants: [], actions: [action] }];
  store.state.actors.unshift({ ...source, campaignId: "other", updatedAt: earlier });
  store.state.actors.push({ ...source, updatedAt: earlier });
  store.state.items.unshift({ ...items[0]!, campaignId: "other", updatedAt: earlier });
  store.state.items.push({ ...items[0]!, updatedAt: earlier });
  const app = await buildApp({ store });
  const confirm = (key: string) => app.inject({
    method: "POST", url: "/api/v1/combats/battle/actions/pending/confirm",
    headers: { "x-user-id": gm, "idempotency-key": key },
    payload: { expectedUpdatedAt: stamp, expectedActorUpdatedAt: action.expectedActorUpdatedAt, expectedItemUpdatedAt: action.expectedItemUpdatedAt },
  });
  try {
    store.state.items[items.length]!.data = { quantity: 4 };
    expect((await confirm("changed")).statusCode).toBe(409);
    expect(store.state.actors.every((actor) => (actor.data.hp as { current: number }).current === 8)).toBe(true);
    store.state.items[items.length]!.data = { quantity: 2 };
    const response = await confirm("valid");
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json();
    expect(result.updatedActors.map((row: { id: string }) => row.id)).toEqual(action.targetActorIds);
    expect(result.undo.expectedActorUpdatedAt[source.id]).toBe(earlier);
    expect(result.undo.expectedItemUpdatedAt[items[0]!.id]).toBe(earlier);
    expect(store.state.items.map((row) => row.data.quantity)).toEqual([2, ...items.map(() => 1), 2]);
    expect((await confirm("valid")).body).toBe(response.body);
  } finally { await app.close(); }
});
