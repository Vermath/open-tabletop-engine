import type { Actor } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { dnd5eSrdMonsterActorData, dnd5eSrdSheet } from "../../../packages/system-sdk/src/index.js";
import { actorActionConsequenceReview } from "./actor-action-review.js";
import { actionRollDisplay } from "./actor-roll-mode.js";
import { actorActionDiceFormula, dnd5eSrdMonsterActionOptions } from "./actor-sheet-data.js";

const components = [{ damageType: "piercing", formula: "1d8+3" }, { damageType: "poison", formula: "2d6" }];
const roll = {
  id: "monster-sting-damage", label: "Sting Damage", formula: "1d8+3+2d6",
  metadata: { damageType: "piercing/poison", damageComponents: components }
};
const actor: Actor = {
  id: "creature", name: "Scorpion", type: "monster", campaignId: "campaign", systemId: "dnd-5e-srd",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", permissions: {},
  data: { monster: { statBlock: { actions: [{
    name: "Sting", attackBonus: 5, damageFormula: roll.formula, ...roll.metadata
  }] } } }
};

describe("Monster damage in the action review", () => {
  it.each([
    ["giant-spider", "monster-bite-damage", "1d8+3 piercing + 2d6 poison"],
    ["scorpion", "monster-sting-damage", "1 piercing + 1d6 poison"],
    ["cultist", "monster-ritual-sickle-damage", "1d4+1 slashing + 1 necrotic"]
  ] as const)("reads %s dice and fixed amounts from the actual sheet", (id, rollId, expected) => {
    const monster = { ...actor, data: dnd5eSrdMonsterActorData(id)! };
    const { quickRolls } = dnd5eSrdSheet(monster, []);
    const option = dnd5eSrdMonsterActionOptions(monster, quickRolls).find((row) => row.rollId === rollId)!;
    const source = quickRolls.find((row) => row.id === rollId)!;
    const display = actionRollDisplay(option, source);
    expect(display.description).toContain(expected);
    expect(actorActionDiceFormula(display)).toBe(source.formula);
    expect(display.resolutionNote).toBeUndefined();
  });

  it("labels both components while retaining the complete roll for the review button", () => {
    const option = dnd5eSrdMonsterActionOptions(actor, [roll])[0]!;
    expect(option.description).toBe("Sting Damage: 1d8+3 piercing + 2d6 poison");
    expect(option.resolutionNote).toBeUndefined();
    expect(actorActionDiceFormula(actionRollDisplay(option, roll))).toBe(roll.formula);
    const critical = actionRollDisplay(option, roll, { rollId: roll.id, formula: "2d8+3+4d6" });
    expect(critical.description).toBe("Sting Damage: 2d8+3+4d6");
    expect(actorActionDiceFormula(critical)).toBe("2d8+3+4d6");
  });

  it("keeps manual guidance for actor-only, absent, malformed or mismatched splits", () => {
    for (const damageComponents of [undefined, [], components.slice(1), [components[0], null],
      [components[0], components[0]], [{ damageType: "piercing", formula: "2d8+3" }, components[1]]]) {
      const sheet = [{ ...roll, metadata: { ...roll.metadata, damageComponents } }];
      expect(dnd5eSrdMonsterActionOptions(actor, sheet)[0]?.resolutionNote).toMatch(/Mixed rider/);
    }
    expect(dnd5eSrdMonsterActionOptions(actor).find((option) => option.rollId === roll.id)?.resolutionNote).toMatch(/Mixed rider/);
    const override = { ...roll, metadata: { ...roll.metadata, calculationOverride: true } };
    expect(dnd5eSrdMonsterActionOptions(actor, [override])[0]?.resolutionNote).toMatch(/Mixed rider/);
  });

  it("shows the rolled split and each target's reported defenses without inferring hidden HP", () => {
    const review = actorActionConsequenceReview(actor.name, {
      rolls: [{ label: roll.label, formula: "2d8+3+4d6", total: 22 }],
      resolution: {
        commitMode: "preview", rollId: roll.id,
        action: { label: roll.label, kind: "free", metadata: {
          damageComponents: [{ damageType: "piercing", formula: "2d8+3" }, { damageType: "poison", formula: "4d6" }],
          damageBreakdown: { poison: 14, piercing: 8 }
        } },
        effects: [
          { type: "damage", targetActorId: "one", amount: 4, before: 12, after: 8, resistance: ["piercing"], immunity: ["poison"] },
          { type: "damage", targetActorId: "two", amount: 36, vulnerability: ["poison"] }
        ]
      }
    });
    expect(review.sections.find((row) => row.id === "rolls")?.items).toContainEqual({
      label: "Before defenses", value: "8 piercing + 14 poison", detail: "2d8+3 piercing + 4d6 poison"
    });
    expect(review.sections.find((row) => row.id === "effects")?.items).toMatchObject([
      { value: "4", detail: "12 to 8 · piercing resistance · poison immunity" },
      { value: "36", detail: "poison vulnerability" }
    ]);
  });

  it("does not infer omitted amounts or attach a split to an attack or item", () => {
    for (const [rollId, damageBreakdown] of [
      [roll.id, { piercing: 3 }], [roll.id, { piercing: 3, poison: "5" }],
      ["monster-sting-attack", { piercing: 3, poison: 5 }], ["item-dagger-damage", { piercing: 3, poison: 5 }]
    ] as const) {
      const review = actorActionConsequenceReview(actor.name, { resolution: {
        commitMode: "preview", rollId,
        action: { label: roll.label, kind: "action", metadata: { ...roll.metadata, damageBreakdown } }
      } });
      expect(review.sections.some((row) => row.id === "rolls")).toBe(false);
    }
  });
});
