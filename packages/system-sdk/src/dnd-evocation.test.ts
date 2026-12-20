import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdActionFormula, dnd5eSrdCompendiumEntry, dnd5eSrdEmpoweredEvocationBonusForSpell,
  dnd5eSrdQuickRolls,
} from "./index.js";

const stamp = { createdAt: "2026-12-20T00:00:00.000Z", updatedAt: "2026-12-20T00:00:00.000Z" };
const wizard: Actor = {
  ...stamp, campaignId: "table", systemId: "dnd-5e-srd", type: "character", id: "mage", name: "Mage", permissions: {},
  data: { class: "Wizard", level: 10, subclass: "evoker", attributes: { intelligence: 18 } },
};
const multiclass: Actor = {
  ...wizard,
  data: { ...wizard.data, classes: [{ className: "Wizard", level: 10 }, { className: "Sorcerer", level: 5 }] },
};
const fireball: Item = {
  ...stamp, campaignId: wizard.campaignId, actorId: wizard.id, systemId: wizard.systemId, id: "nova", name: "Fireball",
  type: "spell", data: { ...dnd5eSrdCompendiumEntry("fireball")!.data, compendiumId: "fireball" },
};

describe("Evoker spell damage", () => {
  it("keeps single-class catalog and upcast formulas consistent without assuming unknown imports are Wizard spells", () => {
    const formula = (actor: Actor, data: Item["data"]) =>
      dnd5eSrdActionFormula(actor, [{ ...fireball, data }], "spell-nova-damage", { spellSlotLevel: 4 });
    expect(formula(wizard, fireball.data)).toBe("8d6+1d6+4");
    expect(formula(multiclass, fireball.data)).toBe("8d6+1d6");
    expect(formula(wizard, { ...fireball.data, classes: undefined })).toBe("8d6+1d6");
    expect(formula(wizard, { ...fireball.data, originFeatSpell: true })).toBe("8d6+1d6");
    expect(formula(wizard, { ...fireball.data, speciesSpell: true })).toBe("8d6+1d6");
    expect(formula({ ...wizard, data: { ...wizard.data, subclass: "illusionist" } }, fireball.data)).toBe("8d6+1d6");
  });

  it("uses the stored granting class even where both class lists contain the spell", () => {
    const mage = { kind: "class", className: "Wizard" };
    const sorcerer = { kind: "class", className: "Sorcerer" };
    const bonus = (extra: Item["data"]) => dnd5eSrdEmpoweredEvocationBonusForSpell(multiclass, { ...fireball.data, ...extra });
    expect(bonus({ spellSources: [mage] })).toBe(4);
    expect(bonus({ spellSources: [sorcerer] })).toBe(0);
    expect(bonus({ spellSources: [mage, sorcerer] })).toBe(0);
    expect(bonus({ spellSources: [mage, sorcerer], preparedForClass: "Wizard" })).toBe(4);
    expect(bonus({ spellSources: [mage], preparedForClass: "Sorcerer" })).toBe(0);
    expect(bonus({ spellSources: [sorcerer], spellcastingClass: "Wizard" })).toBe(0);
    expect(bonus({ spellSources: [{ kind: "origin-feat" }] })).toBe(0);
    expect(bonus({ spellcastingClass: "Wizard", school: "necromancy" })).toBe(0);
    expect(bonus({ spellcastingClass: "Wizard" })).toBe(4);
  });

  it("does not invent a positive bonus and describes the cantrip miss rule", () => {
    const low = { ...wizard, data: { ...wizard.data, attributes: { intelligence: 10 } } };
    expect(dnd5eSrdEmpoweredEvocationBonusForSpell(low, fireball.data)).toBe(0);
    const features = dnd5eSrdQuickRolls(low, []);
    expect(features.find(row => row.id === "feature-evoker-potent-cantrip")?.metadata?.appliesTo).toMatch(/attack miss/);
  });
});
