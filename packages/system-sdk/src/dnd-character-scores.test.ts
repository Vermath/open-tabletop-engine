import { describe, expect, it } from "vitest";
import {
  dnd5eSrdApplyCharacterOrigins, dnd5eSrdCharacterTemplate, dnd5eSrdValidateLevelOneCharacterCreation,
  previewDnd5eSrdCharacterOrigins, type Dnd5eSrdCharacterOriginOptions,
} from "./index.js";

const fighter = dnd5eSrdCharacterTemplate("fighter")!;
const choices = {
  backgroundId: "soldier", speciesId: "dwarf", abilityScoreIncreases: { strength: 2, constitution: 1 },
  classSkillProficiencies: ["acrobatics", "perception"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
  classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", backgroundToolProficiencyChoice: "dice-set",
  weaponMasteryChoices: ["greatsword", "handaxe", "flail"], fightingStyle: "defense",
};
const base = { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 };

describe("level-one score methods", () => {
  it("keeps SDK standard-array calls made before the explicit method field", () => {
    const options = { ...choices, standardArrayAssignment: base };
    expect(dnd5eSrdValidateLevelOneCharacterCreation(fighter, options).issues).toEqual([]);
    expect(dnd5eSrdApplyCharacterOrigins(fighter, options).data.origin).toMatchObject({
      abilityScoreMethod: "standard-array", standardArrayAssignment: base
    });
  });

  it("starts Bardic Inspiration at the final Charisma modifier with one use minimum", () => {
    const bard = dnd5eSrdCharacterTemplate("bard")!;
    for (const [charisma, expected] of [[3, 1], [14, 2], [18, 4]] as const) {
      const initial = dnd5eSrdApplyCharacterOrigins(bard, {
        speciesId: "orc", backgroundId: "soldier", abilityScoreMethod: "manual", abilityScores: { ...base, charisma }
      });
      expect(initial.data.resources).toMatchObject({ bardicInspiration: { current: expected, max: expected, recovery: "long" } });
    }
    expect(bard.data.resources).toMatchObject({ bardicInspiration: { current: 3, max: 3 } });
  });

  it("keeps point buy separate from background and species benefits across preview and creation", () => {
    const options = { ...choices, abilityScoreMethod: "point-buy", abilityScores: base } as const;
    const result = previewDnd5eSrdCharacterOrigins(fighter, options);
    expect(result.issues).toEqual([]);
    const build = dnd5eSrdApplyCharacterOrigins(fighter, options);
    expect(build.data).toEqual(result.proposedData);
    expect(build.data.origin).toMatchObject({ abilityScoreMethod: "point-buy", pointBuyCost: 27, abilityScores: base });
    expect(build.data.attributes).toEqual({ ...base, strength: 17, constitution: 14 });
    expect(result.derived).toMatchObject({ hitPoints: { current: 13, max: 13 }, armorClass: 17, details: { armor: { base: 16, bonus: 1 }, initiative: "1d20+2" } });
    expect(result.derived?.details.equipment).toContainEqual(expect.objectContaining({ name: "Chain Mail" }));
    expect(result.derived?.details.actions).toContainEqual(expect.objectContaining({ label: expect.stringMatching(/Greatsword/i), formula: "1d20+5" }));
  });

  it("accepts manual scores at either bound and shows a heavy armor movement penalty", () => {
    const options = { ...choices, abilityScoreMethod: "manual", abilityScores: { ...base, strength: 3, constitution: 18 } } as const;
    const result = previewDnd5eSrdCharacterOrigins(fighter, options);
    expect(result.issues).toEqual([]);
    expect(result.derived).toMatchObject({
      abilityScores: { strength: 5, constitution: 19 }, hitPoints: { current: 15, max: 15 },
      speed: 20, details: { armorPenalty: -10 },
    });
  });

  it("keeps the original rolls separate from reassignment and later mutations", () => {
    const scoreRoll = { rollId: "roll-1", dice: [[6,6,6,1], [6,5,6,2], [6,6,6,3], [4,3,3,2], [1,1,1,1], [4,4,4,4]] };
    const abilityScores = { strength: 18, dexterity: 17, constitution: 3, intelligence: 18, wisdom: 12, charisma: 10 };
    const options = { ...choices, abilityScoreMethod: "rolled", scoreRoll, abilityScores } as const;
    const result = previewDnd5eSrdCharacterOrigins(fighter, options);
    expect(result.issues).toEqual([]);
    expect(result.derived).toMatchObject({ abilityScores: { ...abilityScores, strength: 20, constitution: 4 }, hitPoints: { current: 8, max: 8 } });
    const receipt = structuredClone(scoreRoll);
    const build = dnd5eSrdApplyCharacterOrigins(fighter, options);
    scoreRoll.dice[0]![3] = 4;
    abilityScores.constitution = 15;
    expect(build.data.origin).toMatchObject({ scoreRoll: receipt, abilityScores: { constitution: 3 } });
    expect(result.proposedData).toEqual(build.data);
  });

  it("rejects mixed sources and unaffordable, forged or invalid scores on every path", () => {
    const invalid: Dnd5eSrdCharacterOriginOptions[] = [
      { abilityScoreMethod: "point-buy", abilityScores: { ...base, charisma: 9 } },
      { abilityScoreMethod: "rolled", abilityScores: base },
      { abilityScoreMethod: "rolled", abilityScores: base, scoreRoll: { rollId: "roll", dice: Array(6).fill([6,6,6,1]) } },
      { abilityScoreMethod: "manual", abilityScores: { ...base, wisdom: 21 } },
      { abilityScoreMethod: "manual", standardArrayAssignment: base, abilityScores: base },
      { abilityScoreMethod: "standard-array", standardArrayAssignment: base, abilityScores: base },
    ];
    for (const scores of invalid) {
      const options = { ...choices, ...scores };
      expect(dnd5eSrdValidateLevelOneCharacterCreation(fighter, options).ok).toBe(false);
      const preview = previewDnd5eSrdCharacterOrigins(fighter, options);
      expect(preview.ok).toBe(false);
      expect(preview.derived).toBeUndefined();
      expect(() => dnd5eSrdApplyCharacterOrigins(fighter, options)).toThrow();
    }
  });
});
