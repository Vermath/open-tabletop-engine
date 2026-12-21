import type { Actor } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import {
  buildDndCustomContent, dnd5eSrdAdvancementWizardBook, dnd5eSrdCharacterTemplate,
  planDndHomebrew, previewDnd5eSrdRules,
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const actor: Actor = timestampedFixture({
  id: "hero", campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: "River",
  data: dnd5eSrdCharacterTemplate("wizard")!.data, permissions: {},
});
const restored = ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"];
const additions = ["disguise-self", "find-familiar"];
const choices = {
  operation: "advancement", hitPointMode: "fixed", wizardSpellbookRecovery: restored,
  wizardSpellbookAdditions: additions, classPreparedSpellChoices: restored.slice(0, 5),
} as const;

it("rebuilds a homebrew starter Wizard's six missing spells separately from two new spells", () => {
  const species = buildDndCustomContent({
    id: "campaign-item:reedfolk", kind: "species", name: "Reedfolk", summary: "Keepers of the river.",
    sourceName: "River group", sourceVersion: "2", contentVersion: "3", license: { usage: "private_home_game", name: "Private" },
    data: { description: "River people", sizeOptions: ["medium"], speed: { walk: 30 },
      languages: ["Common"], traits: [{ name: "Reed gait", description: "Move quietly" }] },
  });
  if (!species.ok) throw new Error(JSON.stringify(species.errors));
  const starter = planDndHomebrew(actor, [], { target: {
    mode: "create", name: actor.name, templateId: "wizard", classSkills: ["arcana", "history"],
    standardArrayAssignment: { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 10, charisma: 12 },
  }, size: "medium" }, [species.entry]);
  const wizard = { ...actor, data: starter.data };
  expect(dnd5eSrdAdvancementWizardBook(wizard)).toEqual({ spellIds: [], recovery: { count: 6, maxSpellLevel: 1 } });
  const preview = previewDnd5eSrdRules({ ...choices, actor: wizard });
  expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
  expect(preview.proposedData).toMatchObject({
    level: 2, spellcasting: { spellbookSpells: [...restored, ...additions], preparedSpells: choices.classPreparedSpellChoices },
  });
  expect(starter.data.spellcasting).toBeUndefined();
  const next = { ...actor, data: preview.proposedData! };
  expect(dnd5eSrdAdvancementWizardBook(next)?.recovery).toBeUndefined();
  const repeat = previewDnd5eSrdRules({ ...choices, actor: next, subclassId: "evoker" });
  expect(repeat.blockers).toContainEqual(expect.objectContaining({ path: "/wizardSpellbookRecovery", code: "rules.choice_not_available" }));
});

it("recovers only the preparation deficit using the prior Wizard tier even for a high-level multiclass", () => {
  const wizard = { ...actor, data: {
    ...actor.data, level: 10, classes: [{ className: "Wizard", level: 2 }, { className: "Cleric", level: 8 }],
    subclasses: { Cleric: "life-domain" }, spellbookSpells: ["shield", "Shield"],
    spellcasting: { preparedSpellsByClass: { Wizard: ["alarm"], Cleric: ["detect-magic"] } },
  } };
  expect(dnd5eSrdAdvancementWizardBook(wizard)).toEqual({
    spellIds: ["shield", "alarm"], recovery: { count: 2, maxSpellLevel: 1 },
  });
  const request = {
    ...choices, actor: wizard, className: "Wizard", subclassId: "evoker", wizardSpellbookAdditions: ["web", "scorching-ray"],
    classPreparedSpellChoices: ["alarm", "shield", "burning-hands", "magic-missile", "web", "scorching-ray"],
  };
  const valid = previewDnd5eSrdRules({ ...request, wizardSpellbookRecovery: ["burning-hands", "magic-missile"] });
  expect(valid.status, JSON.stringify(valid.blockers)).toBe("ready");
  expect(valid.proposedData?.spellcasting).toMatchObject({
    spellbookSpells: ["shield", "alarm", "burning-hands", "magic-missile", "web", "scorching-ray"],
    preparedSpellsByClass: { Cleric: ["detect-magic"] },
  });
  for (const invalid of ["shield", "alarm", "magic-missile", "invisibility", "missing", "fire-bolt", "detect-magic"]) {
    const preview = previewDnd5eSrdRules({
      ...request, wizardSpellbookRecovery: [invalid, "magic-missile"], serverAlwaysPreparedSpellIds: ["detect-magic"],
    });
    expect(preview.blockers, invalid).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/^\/wizardSpellbookRecovery\//) }));
    expect(preview.proposedData).toBeUndefined();
  }
});

it("blocks malformed books without losing prior entries and rejects overlapping recovery or extra grants", () => {
  const corrupt = { ...actor, data: { ...actor.data, spellcasting: { spellbookSpells: ["alarm", "unknown"] } } };
  const invalid = previewDnd5eSrdRules({ ...choices, actor: corrupt });
  expect(invalid.blockers).toContainEqual(expect.objectContaining({ code: "rules.invalid_spellbook" }));
  expect(invalid.proposedData).toBeUndefined();
  expect(previewDnd5eSrdRules({ ...choices, actor, wizardSpellbookRecovery: undefined }).blockers)
    .toContainEqual(expect.objectContaining({ path: "/wizardSpellbookRecovery", code: "rules.choice_required" }));
  expect(previewDnd5eSrdRules({ ...choices, actor, wizardSpellbookRecovery: [...restored, "sleep"] }).blockers)
    .toContainEqual(expect.objectContaining({ path: "/wizardSpellbookRecovery", code: "rules.invalid_count" }));
  expect(previewDnd5eSrdRules({ ...choices, actor, wizardSpellbookAdditions: ["alarm", "find-familiar"] }).blockers)
    .toContainEqual(expect.objectContaining({ code: "rules.spell_already_known" }));
});
