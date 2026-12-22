import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  applyStellarFrontiersAdvancement, applyStellarFrontiersCondition, applyStellarFrontiersRest, stellarFrontiersAdvancementOptions, stellarFrontiersAttackHits,
  stellarFrontiersCharacterTemplates, stellarFrontiersCompendium, stellarFrontiersCompendiumEntry, stellarFrontiersDefense, stellarFrontiersEncounterThreats,
  stellarFrontiersQuickRolls, stellarFrontiersSheet, useStellarFrontiersAction,
} from "./index.js";

const at = "2026-07-01T12:00:00.000Z";
const base = { campaignId: "camp", systemId: "stellar-frontiers", createdAt: at, updatedAt: at };

function recruit(templateId: string): { actor: Actor; items: Item[] } {
  const template = stellarFrontiersCharacterTemplates().find((entry) => entry.id === templateId)!;
  return {
    actor: { ...base, id: templateId, name: template.name, type: template.actorType, permissions: {}, data: template.data } as Actor,
    items: template.items.map(({ entryId }) => gear(entryId, templateId)),
  };
}
function gear(entryId: string, actorId: string): Item {
  const { type, name, data } = stellarFrontiersCompendiumEntry(entryId)!;
  return { ...base, id: entryId, actorId, type, name, data } as Item;
}
const formula = (actor: Actor, items: Item[], id: string) => stellarFrontiersQuickRolls(actor, items).find((roll) => roll.id === id)?.formula;

describe("Stellar Frontiers content", () => {
  it("only refers to entries, conditions and templates that exist", () => {
    const entries = stellarFrontiersCompendium();
    const ids = new Set(entries.map((entry) => entry.id));
    expect(ids.size).toBe(entries.length);
    const conditions = new Set(entries.filter((entry) => entry.type === "condition").flatMap((entry) => [entry.id, entry.name]));
    for (const { id, data } of entries) for (const key of ["clearsCondition", "appliesCondition", "targetCondition"]) {
      if (data[key] !== undefined) expect(conditions.has(String(data[key])), `${id} ${key}`).toBe(true);
    }
    const templates = stellarFrontiersCharacterTemplates();
    for (const template of templates) for (const { entryId } of template.items) expect(ids.has(entryId), `${template.id} ${entryId}`).toBe(true);
    for (const threat of stellarFrontiersEncounterThreats()) expect(templates.some((template) => template.id === threat.data?.templateId), threat.id).toBe(true);
  });

  it("never lets a caller change the shared catalog", () => {
    stellarFrontiersCompendiumEntry("laser-carbine")!.data.damage = "99d99";
    stellarFrontiersCharacterTemplates()[0]!.data.rank = 9;
    expect(stellarFrontiersCompendiumEntry("laser-carbine")!.data.damage).toBe("1d8");
    expect(stellarFrontiersCharacterTemplates()[0]!.data.rank).toBe(1);
  });

  it("gives every starting role at least one action it can afford", () => {
    for (const template of stellarFrontiersCharacterTemplates()) {
      const { actor, items } = recruit(template.id);
      const actions = stellarFrontiersQuickRolls(actor, items).filter((roll) => /^(gear|talent)-/.test(roll.id));
      expect(actions.length, template.id).toBeGreaterThan(0);
      for (const action of actions) expect(() => useStellarFrontiersAction(actor, items, action.id), `${template.id} ${action.id}`).not.toThrow();
    }
  });
});

describe("Stellar Frontiers combat", () => {
  it("adds one suit of armor and conditions to Defense", () => {
    const { actor, items } = recruit("breach-marine");
    expect(stellarFrontiersDefense(actor, items)).toEqual({ value: 14, parts: [{ label: "Base", value: 10 }, { label: "Pilot", value: 1 }, { label: "Boarding Armor", value: 3 }] });
    expect(stellarFrontiersDefense(actor, [...items, gear("flight-suit", actor.id)]).value).toBe(14);
    const covered = { ...actor, data: applyStellarFrontiersCondition(actor, "in-cover") };
    expect(stellarFrontiersSheet(covered, items).defense.value).toBe(16);
    const removed = items.map((item) => item.id === "boarding-armor" ? { ...item, data: { ...item.data, equipped: false } } : item);
    expect(stellarFrontiersDefense(actor, removed).value).toBe(11);
  });

  it("slows piloting in a powered shell", () => {
    const { actor } = recruit("freighter-pilot");
    const shell = [gear("powered-shell", actor.id)];
    expect(formula(actor, shell, "aptitude-pilot")).toBe("1d20+1");
    expect(formula(actor, shell, "aptitude-combat")).toBe("1d20+1");
    expect(stellarFrontiersDefense(actor, shell).value).toBe(16);
  });

  it("applies each condition only to the checks it names", () => {
    const { actor, items } = recruit("breach-marine");
    const pinned = { ...actor, data: applyStellarFrontiersCondition(actor, "pinned") };
    expect(formula(pinned, items, "gear-rail-rifle-attack")).toBe("2d20kl1+3");
    expect(formula(pinned, items, "aptitude-charm")).toBe("1d20+1");
    const tired = { ...actor, data: applyStellarFrontiersCondition(actor, "fatigued") };
    expect(formula(tired, items, "aptitude-charm")).toBe("1d20+1-1d4");
  });

  it("hits on Defense, always on a natural 20 and never on a natural 1", () => {
    const { actor, items } = recruit("breach-marine");
    expect(stellarFrontiersAttackHits(actor, items, 14, 11)).toBe(true);
    expect(stellarFrontiersAttackHits(actor, items, 13, 10)).toBe(false);
    expect(stellarFrontiersAttackHits(actor, items, 3, 20)).toBe(true);
    expect(stellarFrontiersAttackHits(actor, items, 30, 1)).toBe(false);
  });

  it("spends one torpedo on damage and none on the attack roll", () => {
    const { actor, items } = recruit("patrol-cutter");
    expect(useStellarFrontiersAction(actor, items, "gear-seeker-torpedo-attack").consumed).toEqual([]);
    expect(useStellarFrontiersAction(actor, items, "gear-seeker-torpedo-damage").consumed).toEqual([expect.objectContaining({ type: "itemQuantity", remaining: 3 })]);
  });

  it("starts a newly learned talent with its own charges", () => {
    const { actor } = recruit("breach-marine");
    const hijack = [gear("signal-hijack", actor.id)];
    const used = useStellarFrontiersAction(actor, hijack, "talent-signal-hijack-effect");
    expect(used.data.resources).toEqual({ signalHijack: { current: 0, max: 1, recovery: "short" } });
    expect(() => useStellarFrontiersAction({ ...actor, data: used.data }, hijack, "talent-signal-hijack-effect")).toThrow("Insufficient signal hijack");
  });
});

describe("Stellar Frontiers progress", () => {
  it("lets a character choose the aptitude for a new rank, up to 6", () => {
    const { actor } = recruit("envoy");
    const next = applyStellarFrontiersAdvancement(actor, "rank-up-science");
    expect(next).toMatchObject({ rank: 2, aptitudes: { charm: 3, science: 2 }, hp: { current: 16, max: 16 }, strain: { max: 7 } });
    expect(applyStellarFrontiersAdvancement(actor, "rank-up").aptitudes).toMatchObject({ charm: 4 });
    const expert = { ...actor, data: { ...actor.data, aptitudes: { ...(actor.data.aptitudes as object), charm: 6 } } };
    expect(stellarFrontiersAdvancementOptions(expert).map((option) => option.id)).not.toContain("rank-up-charm");
    expect(applyStellarFrontiersAdvancement(expert, "rank-up").aptitudes).toMatchObject({ charm: 6 });
  });

  it("restores some vitality on a breather and all of it in downtime", () => {
    const { actor } = recruit("field-medic");
    const hurt = { ...actor, data: { ...actor.data, hp: { current: 2, max: 14 } } };
    expect(applyStellarFrontiersRest(hurt, "short").data.hp).toEqual({ current: 5, max: 14 });
    expect(applyStellarFrontiersRest(hurt, "long")).toMatchObject({ recovered: { hp: 12 }, data: { hp: { current: 14, max: 14 } } });
  });
});
