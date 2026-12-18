import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compendiumEntries, compendiumRules, threatIds, threats } from "./fixtures/srd-catalog.js";
import { buildApp } from "./fixtures/legacy-build-app.js";

const authHeaders = { "x-user-id": "usr_demo_gm" };
let app: Awaited<ReturnType<typeof buildApp>>;

beforeEach(async () => { app = await buildApp(); });
afterEach(async () => { await app?.close(); });

describe("D&D SRD catalogs", () => {
  it("exposes compendium entries with SRD rule metadata", async () => {
    expect(compendiumEntries).toHaveLength(506);
    expect(compendiumRules).toHaveLength(30);
    const compendium = await app.inject({
      method: "GET",
      url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/compendium",
      headers: authHeaders
    });
    expect(compendium.statusCode).toBe(200);
    const dndCompendiumEntries = compendium.json().entries as Array<{ id: string; type: string; data: Record<string, unknown> }>;
    const officialSrdConditionIds = [
      "blinded",
      "charmed",
      "deafened",
      "exhaustion",
      "frightened",
      "grappled",
      "incapacitated",
      "invisible",
      "paralyzed",
      "petrified",
      "poisoned",
      "prone",
      "restrained",
      "stunned",
      "unconscious"
    ];
    expect(dndCompendiumEntries.filter((entry) => entry.type === "condition").map((entry) => entry.id)).toEqual(expect.arrayContaining([...officialSrdConditionIds, "magic-initiate"]));
    for (const [id, data] of compendiumRules) {
      expect(dndCompendiumEntries.find((entry) => entry.id === id)?.data, id).toEqual(expect.objectContaining(data));
    }

    // Match against every entry with that ID, preserving arrayContaining's
    // behavior even if two types share an identifier.
    for (const [id, name, data] of compendiumEntries) {
      const fields = data ? { id, name, data: expect.objectContaining(data) } : { id, name };
      const candidates = dndCompendiumEntries.filter((entry) => entry.id === id);
      expect(candidates, id).toEqual(expect.arrayContaining([expect.objectContaining(fields)]));
    }
  });

  it("exposes monster threats with budgets and attacks", async () => {
    expect(threatIds).toHaveLength(306);
    expect(threats).toHaveLength(186);
    const dndThreats = await app.inject({
      method: "GET",
      url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/encounter-threats",
      headers: authHeaders
    });
    expect(dndThreats.statusCode).toBe(200);
    const dndThreatList = dndThreats.json() as Array<{ id: string }>;
    expect(dndThreatList.map((threat) => threat.id)).toEqual(expect.arrayContaining(threatIds));
    for (const [id, budget, challengeRating, data] of threats) {
      expect(dndThreatList.find((threat) => threat.id === id), id).toEqual(expect.objectContaining({
        id, budget, challengeRating, data: expect.objectContaining(data)
      }));
    }
  });
});
