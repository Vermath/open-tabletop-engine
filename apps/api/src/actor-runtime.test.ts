import { emptyState, type Actor, type CalculationOverride } from "@open-tabletop/core";
import * as sdk from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { calculationOverrideContextForActor, systemCastingRequestError, systemQuickRollsForStore, systemSheetForStore } from "./actor-runtime.js";
import { createTemplateItems } from "./character-portability.js";
import { MemoryStateStore } from "./store.js";
import { advancementOptionsForActor, applySystemCondition, characterTemplatesForSystem, systemActionFormula } from "./system-catalog.js";

const at = "2026-12-01T12:00:00.000Z";

function character(systemId: string) {
  const template = characterTemplatesForSystem(systemId)[0]!;
  const actor: Actor = {
    id: "hero", campaignId: "party", systemId, name: template.name, type: "character", data: structuredClone(template.data),
    permissions: {}, createdAt: at, updatedAt: at,
  };
  return { actor, items: createTemplateItems(actor.campaignId, actor, template) };
}

describe("bundled actor runtime", () => {
  it("keeps the legacy upper cap for a formula-only roll without silently changing a reviewed or applied slot", () => {
    const check = (options: Record<string, unknown>) => systemCastingRequestError("dnd-5e-srd", {
      rollId: "spell-healing-word-healing", spellSlotLevel: 99999999, ...options
    });
    expect(check({})).toBeUndefined();
    expect(check({ consumeResources: false, applyEffect: false })).toBeUndefined();
    for (const request of [
      { consumeResources: true }, { applyEffect: true }, { prepare: true }, { preparedPreviewKey: "bound" },
      { continuationId: "attack" }, { weaponMastery: { use: true } }, { spellSlotLevel: 0 }, { spellSlotLevel: 2.5 },
    ]) expect(check(request)).toContain("from 1 to 9");
    expect(check({ spellSlotLevel: 9, prepare: true, consumeResources: true })).toBeUndefined();
    expect(check({ useFreeResource: true })).toContain("one casting resource");
  });

  it.each([
    { systemId: "dnd-5e-srd", sheet: sdk.dnd5eSrdSheet, advance: sdk.dnd5eSrdAdvancementOptions, condition: sdk.applyDnd5eSrdCondition, id: "blessed" },
    { systemId: "generic-fantasy", sheet: sdk.genericFantasySheet, advance: sdk.genericFantasyAdvancementOptions, condition: sdk.applyGenericFantasyCondition, id: "poisoned" },
    { systemId: "stellar-frontiers", sheet: sdk.stellarFrontiersSheet, advance: sdk.stellarFrontiersAdvancementOptions, condition: sdk.applyStellarFrontiersCondition, id: "locked-in" },
    { systemId: "mystic-noir", sheet: sdk.mysticNoirSheet, advance: sdk.mysticNoirAdvancementOptions, condition: sdk.applyMysticNoirCondition, id: "focused" },
  ])("uses the $systemId rules for a template character", ({ systemId, sheet, advance, condition, id }) => {
    const store = new MemoryStateStore(emptyState());
    const { actor, items } = character(systemId);
    const expected = sheet(actor, items);
    expect(systemSheetForStore(store, actor, items)).toEqual(expected);
    expect(systemQuickRollsForStore(store, actor, items)).toEqual(expected.quickRolls);
    expect(advancementOptionsForActor(actor)).toEqual(advance(actor));
    expect(applySystemCondition(actor, id, at)).toEqual(condition(actor, id, at));
  });

  it("preserves active, stale and cleared overrides without considering a different campaign's history", () => {
    const store = new MemoryStateStore(emptyState());
    const { actor, items } = character("dnd-5e-srd");
    const explanation = sdk.dnd5eSrdCalculationExplanation(actor, items);
    const context = () => calculationOverrideContextForActor(store, actor, items);
    const empty = sdk.buildDnd5eSrdCalculationOverrideContext(explanation, []);
    const baseSheet = systemSheetForStore(store, actor, items);
    const baseRolls = systemQuickRollsForStore(store, actor, items);
    const record = (fieldId: string, effectiveValue: string | number): CalculationOverride => ({
      id: "override-" + fieldId, campaignId: actor.campaignId, actorId: actor.id, systemId: actor.systemId, fieldId,
      rulesVersion: explanation.rulesVersion, source: "gm_manual", effectiveValue,
      baseValue: explanation.fields.find((field) => field.id === fieldId)!.result,
      reason: "House rule", createdByUserId: "gm", createdAt: at, updatedAt: at,
    });
    const initiative = record("initiative", "1d20+21");
    const armor = record("armor-class", 24);
    expect(context()).toEqual(empty);
    store.state.calculationOverrides.push({ ...armor, id: "other-party", campaignId: "other" });
    expect(context()).toEqual(empty);

    store.state.calculationOverrides.push(initiative, armor);
    expect(context()).toEqual(sdk.buildDnd5eSrdCalculationOverrideContext(explanation, [initiative, armor]));
    expect(systemSheetForStore(store, actor, items)).toMatchObject({ data: { armorClass: 24 } });
    expect(systemQuickRollsForStore(store, actor, items)).toContainEqual(expect.objectContaining({ id: "initiative", formula: "1d20+21" }));
    expect(systemActionFormula(actor, items, "initiative", {}, context())).toBe("1d20+21");

    initiative.baseValue = "1d20-100";
    armor.rulesVersion = "outdated";
    expect(context()?.rejected.map((row) => row.fieldId).sort()).toEqual(["armor-class", "initiative"]);
    expect(systemSheetForStore(store, actor, items)).toEqual(baseSheet);
    expect(systemQuickRollsForStore(store, actor, items)).toEqual(baseRolls);
    initiative.clearedAt = armor.clearedAt = at;
    expect(context()).toEqual(empty);
    expect(systemSheetForStore(store, actor, items)).toEqual(baseSheet);
    expect(systemQuickRollsForStore(store, actor, items)).toEqual(baseRolls);
  });
});
