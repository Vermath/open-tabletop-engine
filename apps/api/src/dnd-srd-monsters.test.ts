import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { srdMonsterCases, type SrdMonsterCase } from "./fixtures/srd-monster-cases.js";

// A fresh campaign per group bounds the state cloned on each durable write.
// Goblin Boss and Giant Spider remain in the end-to-end condition and attack
// scenario in app.test.ts, where later steps depend on those exact actors.
const batchSize = 24;
const batches = Array.from({ length: Math.ceil(srdMonsterCases.length / batchSize) }, (_, index) => {
  const cases = srdMonsterCases.slice(index * batchSize, (index + 1) * batchSize);
  return { first: cases[0]!.threatId, last: cases.at(-1)!.threatId, cases };
});

async function checkMonster(app: Awaited<ReturnType<typeof buildApp>>, entry: SrdMonsterCase) {
  const { threatId, name } = entry;
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/monsters",
    headers: { "x-user-id": "usr_demo_gm" },
    payload: { threatId, name }
  });
  expect(response.statusCode, threatId).toBe(200);
  const { actor, sheet } = response.json();
  expect(actor, threatId).toEqual(expect.objectContaining({ systemId: "dnd-5e-srd", type: "monster", name }));
  if (entry.stats) {
    expect(actor.data, threatId).toEqual(expect.objectContaining(entry.stats));
  }
  if (entry.traits) {
    expect(actor.data.monster.statBlock, threatId).toEqual(expect.objectContaining({
      ...(entry.creatureType ? { creatureType: entry.creatureType } : {}),
      traits: expect.arrayContaining(entry.traits.map((name) => expect.objectContaining({ name })))
    }));
  }
  const rolls = entry.rolls.map(([id, label, formula, metadata]) => expect.objectContaining({
    id, label, formula, ...(metadata ? { metadata: expect.objectContaining(metadata) } : {})
  }));
  expect(sheet.quickRolls, threatId).toEqual(expect.arrayContaining(rolls));
}

describe("D&D SRD monsters", () => {
  it("retains the full independent stat, trait and quick roll fixture coverage", () => {
    expect(srdMonsterCases).toHaveLength(283);
    expect(new Set(srdMonsterCases.map(({ threatId }) => threatId)).size).toBe(283);
    expect(srdMonsterCases.filter(({ stats }) => stats)).toHaveLength(281);
    expect(srdMonsterCases.flatMap(({ traits }) => traits ?? [])).toHaveLength(32);
    const rolls = srdMonsterCases.flatMap((entry) => entry.rolls);
    expect(rolls).toHaveLength(790);
    expect(rolls.filter(([, , , metadata]) => metadata)).toHaveLength(248);
  });

  it.each(batches)("creates $first through $last using the campaign API", async ({ cases }) => {
    const app = await buildApp();
    try {
      for (const entry of cases) await checkMonster(app, entry);
    } finally {
      await app.close();
    }
  });
});
