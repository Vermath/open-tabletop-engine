import { describe, expect, it } from "vitest";
import { dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates } from "../../../packages/system-sdk/src/index.js";
import { spellBlurb } from "./character-creator-dialog.js";
import * as guide from "./character-guide.js";
import { previewAttacks } from "./character-sheet-preview.js";

const origins = dnd5eSrdCharacterOrigins();

describe("character creator help", () => {
  it("explains every class feature, trait, feat, skill and mastery the creator shows", () => {
    for (const template of dnd5eSrdCharacterTemplates()) {
      const entry = guide.classGuides[template.id]!;
      expect(Object.keys(entry.features).sort(), template.id).toEqual([...template.data.features as string[]].sort());
    }
    for (const species of origins.species) {
      expect(guide.speciesGuides[species.id], species.id).toBeTruthy();
      for (const trait of species.traits) expect(guide.traitGuides[trait], trait).toBeTruthy();
    }
    for (const lineage of origins.gnomeLineages) expect(guide.gnomeLineageGuides[lineage.id], lineage.id).toBeTruthy();
    for (const background of origins.backgrounds) expect(guide.backgroundGuides[background.id], background.id).toBeTruthy();
    for (const feat of origins.originFeats) expect(guide.featGuides[feat], feat).toBeTruthy();
    for (const skill of origins.skills) expect(guide.skillGuides[skill.id], skill.id).toBeTruthy();
    for (const weapon of origins.weaponMasteryOptions) expect(guide.masteryGuides[weapon.mastery], weapon.mastery).toBeTruthy();
  });

  it("gives every spell a summary, casting time and range", () => {
    for (const spell of origins.spellOptions) {
      expect(spell.castingTime && spell.range, spell.id).toBeTruthy();
      expect(spellBlurb(spell.summary), spell.id).toMatch(/^[A-Z].+\.$/);
    }
    expect(spellBlurb("Sorcerer and Wizard evocation cantrip that bursts acid in a small area.")).toBe("Bursts acid in a small area.");
    expect(spellBlurb("Ranged spell attack that deals fire damage.")).toBe("Ranged spell attack that deals fire damage.");
  });

  it("shows each weapon or spell attack beside its damage", () => {
    expect(previewAttacks([
      { label: "Second Wind Healing", formula: "1d10+1", kind: "bonusAction" },
      { label: "Greatsword Attack", formula: "1d20+5", kind: "action" },
      { label: "Quarterstaff Attack", formula: "1d20+2", kind: "action" },
      { label: "Quarterstaff Damage", formula: "1d6+0", kind: "free" },
      { label: "Greatsword Damage", formula: "2d6+3", kind: "free" },
      { label: "Greatsword Attack", formula: "1d20+5", kind: "action" }
    ])).toEqual([{ name: "Greatsword", hit: "+5", damage: "2d6+3" }, { name: "Quarterstaff", hit: "+2", damage: "1d6" }]);
  });
});
