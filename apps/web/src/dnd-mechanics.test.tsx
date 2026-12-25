import type { Actor, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildDndCustomContent, dnd5eSrdQuickRolls, planDndHomebrew } from "../../../packages/system-sdk/src/index.js";
import { actorActionResourcePlan } from "./actor-action-resources.js";
import { blankCustomInput, prepareCustomContent, storedCustomInput } from "./dnd-custom-content-draft.js";
import type { DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import { DndHomebrewFields } from "./dnd-homebrew-fields.js";
import { DndHomebrewRules } from "./dnd-homebrew-rules.js";
import { featureLines, mechanicLines } from "./dnd-mechanics-text.js";
import { bookSpells, matchesSpell } from "./spellbook/actions.js";

const wolf = { size: "medium", creatureType: "Beast", armorClass: 12, hitPoints: 11, hitDice: "2d8", challengeRating: "1/4", proficiencyBonus: 2,
  speed: { walk: 40 }, abilities: { strength: 14, dexterity: 15, constitution: 12, intelligence: 3, wisdom: 12, charisma: 6 }, actions: [] };

function warrior() {
  const input = blankCustomInput("class");
  Object.assign(input, { name: "Warrior", summary: "Fury builds." });
  Object.assign(input.data, {
    description: "Fight.", hitDie: "d12", primaryAbilities: ["strength"], savingThrows: ["strength", "constitution"], skillProficiencies: ["athletics", "perception", "survival"],
    multiclassPrerequisites: [{ ability: "strength", minimum: 13 }],
    resources: [{ name: "Fury", maximum: [{ level: 1, max: 5 }], recovery: "none", startsEmpty: true }],
    features: [
      { level: 1, name: "Whirlwind", description: "Spin.", ability: { timing: "action", range: "Self", saveAbility: "dexterity", damageFormula: "2d6", damageType: "slashing",
        areaEffect: { shape: "emanation", sizeFt: 10 }, affects: "enemies", resourceCost: { resource: "fury", amount: 3 } } },
      { level: 1, name: "Battle Rage", description: "Hits feed your fury.", triggers: [{ event: "weaponHit", program: { target: "source", limit: "turn", predicates: [], steps: [{ kind: "resource", resource: "fury", delta: 1 }] } }] },
      { level: 1, name: "Thick Skin", description: "Tough.", passive: { boost: { armorClass: 1 }, resistance: ["cold"], conditionImmunity: ["frightened"] } },
      { level: 1, name: "Call Wolf", description: "A friend.", ability: { timing: "bonus", range: "30 ft", creature: { kind: "companion", forms: [{ name: "Wolf", statBlock: wolf }] } } },
    ],
  });
  return input;
}

describe("the pieces a DM can build with", () => {
  it("keeps every piece in a device draft and through the preview", () => {
    const input = warrior();
    expect(storedCustomInput(input)).toEqual(input);
    const { payload, issues } = prepareCustomContent(input);
    expect(issues).toEqual([]);
    const built = buildDndCustomContent({ id: "campaign-item:warrior", ...payload });
    expect(built.ok ? [] : built.errors).toEqual([]);
    (input.data.features as Array<Record<string, unknown>>)[0]!.ability = { note: "https://example.com" };
    expect(storedCustomInput(input)).toBeUndefined();
  });

  it("shows each part in the editor, with campaign monsters to call", () => {
    const input = warrior();
    const monster = { item: { id: "itm" }, entry: { type: "monster", name: "Dire Boar", data: { ...wolf, customContentKind: "monster" } } } as unknown as DndCustomContentRecord;
    const html = renderToStaticMarkup(<DndHomebrewFields kind="class" records={[monster]} data={input.data} setData={vi.fn()} replaceData={vi.fn()} />);
    for (const words of ["Starts empty and builds up", "Whirlwind", "Enemies only", "Feature 1 ability", "Costs (points)", "Feature 2 trigger 1", "Feature 3 always gives", "Remove Wolf", "Dire Boar"]) expect(html).toContain(words);
    // A feature can't point at one table's characters or maps, and can't ask for a cost.
    for (const words of ["Map position", "Source cost"]) expect(html).not.toContain(words);
    const spell = blankCustomInput("spell");
    expect(renderToStaticMarkup(<DndHomebrewFields kind="spell" records={[]} data={spell.data} setData={vi.fn()} replaceData={vi.fn()} />)).toContain("Extra dice per slot level");
  });

  it("tells players in plain words what happens by itself", () => {
    const rows = warrior().data.features as Array<Record<string, unknown>>;
    expect(rows.map(featureLines)).toEqual([
      ["Action · Self", "dexterity save · 2d6 slashing", "10-foot emanation, enemies only", "Costs 3 fury"],
      ["Weapon hits → gain 1 fury (you, once per turn)"],
      ["Always · +1 AC", "Always · Resistance to cold", "Always · Can’t be frightened"],
      ["Bonus action · 30 ft", "Calls Wolf"],
    ].map((lines, index) => index === 1 ? [expect.stringMatching(/ → gain 1 fury \(you, once per turn\)$/)] : lines));
    expect(mechanicLines({ zone: { triggers: ["entry", "end"], difficultTerrain: true }, conditions: ["stunned"], conditionDuration: "1 minute", repeatSave: true }))
      .toEqual(["Target is stunned for 1 minute, with a new save each turn", "Stays on the map, difficult terrain, acts when a creature enters, at the end of its turn"]);
  });

  it("lists class abilities as abilities with their price, not as cantrips", () => {
    const { payload } = prepareCustomContent(warrior());
    const built = buildDndCustomContent({ id: "campaign-item:warrior", ...payload });
    if (!built.ok) throw new Error("unbuilt");
    const blank = { id: "hero", campaignId: "camp", systemId: "dnd-5e-srd", name: "Garr", type: "character", data: {}, permissions: {}, createdAt: "a", updatedAt: "a" } as Actor;
    const plan = planDndHomebrew(blank, [], { target: { mode: "create", name: "Garr", classSkills: ["athletics", "survival"],
      standardArrayAssignment: { strength: 15, dexterity: 13, constitution: 14, intelligence: 8, wisdom: 12, charisma: 10 } } }, [built.entry]);
    const actor = { ...blank, data: plan.data };
    const items = plan.items.map((row, index): Item => ({ ...row, id: "own" + index, campaignId: "camp", actorId: "hero", systemId: actor.systemId, createdAt: "a", updatedAt: "a" }));
    const rolls = dnd5eSrdQuickRolls(actor, items);
    const book = bookSpells(actor, items, rolls);
    const spin = book.find((row) => row.item.name === "Whirlwind")!;
    expect(spin.status).toBe("Ability");
    expect(matchesSpell(spin, "Cantrips", "")).toBe(false);
    expect(matchesSpell(spin, "Abilities", "")).toBe(true);
    const roll = rolls.find((row) => row.id === "spell-" + spin.item.id + "-damage")!;
    expect(actorActionResourcePlan(actor, items, roll.id, true, undefined, undefined, roll).control).toEqual({ kind: "fixed", label: "Costs 3 Fury · 0 left" });
    const html = renderToStaticMarkup(<DndHomebrewRules actor={actor} items={items} />);
    expect(html).toContain("Campaign rules · 1");
    expect(html).toContain("Fury · up to 5 · starts empty");
    expect(html).toContain("Costs 3 fury");
  });
});
