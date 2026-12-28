import { describe, expect, it } from "vitest";
import { dndRuleConditions, dndRuleDamageTypes } from "@open-tabletop/api-contracts/table-rules";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS } from "./dnd-monster-stat-blocks.js";
import {
  dnd5eSrdEncounterPlan,
  dnd5eSrdEncounterThreat,
  dnd5eSrdEncounterThreats,
  dnd5eSrdMonsterActorData,
  dnd5eSrdMonsterCatalog,
} from "./index.js";

describe("bundled SRD encounter threats", () => {
  it("uses table damage types and recognized condition names in every defense", () => {
    const conditions = new Set<string>([...dndRuleConditions, "exhaustion", "incapacitated", "paralyzed", "petrified", "stunned", "unconscious"]);
    for (const [id, block] of Object.entries(DND_5E_SRD_MONSTER_STAT_BLOCKS)) {
      for (const kind of Object.values(block.damageDefenses ?? {}).flat()) expect(dndRuleDamageTypes, id).toContain(kind);
      for (const condition of block.conditionImmunities ?? []) expect(conditions.has(condition), id + "/" + condition).toBe(true);
    }
  });

  it("shares no mutable records or nested collections across aliases or callers", () => {
    const seen = new WeakSet<object>();
    function check(value: unknown, path: string) {
      if (value === null || typeof value !== "object") return;
      if (seen.has(value)) throw new Error(`Shared catalog object at ${path}`);
      seen.add(value);
      for (const [name, nested] of Object.entries(value)) check(nested, `${path}.${name}`);
    }
    for (const threat of dnd5eSrdEncounterThreats()) {
      check(threat, `list.${threat.id}`);
      check(dnd5eSrdEncounterThreat(threat.id), `lookup.${threat.id}`);
    }
  });

  it("shares data only for repeated choices within one plan, preserving aliases, order and the empty default", () => {
    const selections = ["goblin-minion", "missing", "goblin-warrior", "goblin-minion"].map((id, index) => ({ id, count: index + 1 }));
    const { threats } = dnd5eSrdEncounterPlan([], selections);
    expect(threats.map(({ id, count }) => ({ id, count }))).toEqual([selections[0], selections[2], selections[3]]);
    expect(threats[0]!.data).toBe(threats[2]!.data);
    expect(threats[0]!.data).not.toBe(threats[1]!.data);
    expect(threats[0]!.data).not.toBe(dnd5eSrdEncounterPlan([], selections).threats[0]!.data);
    expect(dnd5eSrdEncounterPlan([], []).threats[0]!.id).toBe(dnd5eSrdEncounterThreats()[0]!.id);
    expect(dnd5eSrdEncounterPlan([], [selections[1]!]).threats).toEqual([]);
  });

  it("skips unfilled slots without treating a sparse selection as the empty default", () => {
    const selections = new Array<{ id: string; count: number }>(3);
    expect(dnd5eSrdEncounterPlan([], selections).threats).toEqual([]);
    selections[1] = { id: "aboleth", count: 2 };
    expect(dnd5eSrdEncounterPlan([], selections)).toEqual(dnd5eSrdEncounterPlan([], [selections[1]]));
  });

  it("maps every encounter picker entry to its stat block, actor and compendium record", () => {
    const threats = dnd5eSrdEncounterThreats();
    const catalog = dnd5eSrdMonsterCatalog();
    expect(new Set(threats.map(({ id }) => id)).size).toBe(threats.length);
    expect(catalog).toHaveLength(threats.length);
    expect(catalog.length).toBeGreaterThanOrEqual(313);
    for (const [index, threat] of threats.entries()) {
      expect(dnd5eSrdEncounterThreat(threat.id), threat.id).toStrictEqual(threat);
      expect(dnd5eSrdMonsterActorData(threat.id), threat.id).toMatchObject({
        monster: {
          threatId: threat.id,
          role: threat.role,
          summary: threat.summary,
          statBlock: threat.data,
        },
        xp: threat.budget,
      });
      expect(catalog[index], threat.id).toMatchObject({
        id: `srd-monster:${threat.id}`,
        name: threat.name,
        summary: threat.summary,
        data: { challengeRating: threat.challengeRating },
      });
    }
    expect(dnd5eSrdEncounterThreat("constructor")).toBeUndefined();
    expect(dnd5eSrdMonsterActorData("missing-threat")).toBeUndefined();
  });

  it("keeps the legacy goblin alias and isolates nested edits to each draft and actor", () => {
    const threats = dnd5eSrdEncounterThreats();
    const alias = threats.find((entry) => entry.id === "goblin-minion")!;
    const original = threats.find((entry) => entry.id === "goblin-warrior")!;
    expect(alias).toMatchObject({ name: "Goblin Minion", role: "minion", data: original.data });
    const before = dnd5eSrdEncounterThreat(alias.id)!;
    const actor = dnd5eSrdMonsterActorData(alias.id)!;
    (alias.data!.abilities as Record<string, unknown>).local = true;
    (actor.attributes as Record<string, unknown>).changed = true;
    expect(original.data).toStrictEqual(before.data);
    expect(dnd5eSrdEncounterThreat(alias.id)).toStrictEqual(before);
    expect(dnd5eSrdMonsterActorData(alias.id)!.attributes).toStrictEqual(before.data!.abilities);
  });
});
