import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  DND_5E_SRD_ACTOR_SCHEMA_VERSION,
  DND_5E_SRD_ITEM_SCHEMA_VERSION,
  DND_5E_SRD_REPAIR_PREVIEW_VERSION,
  DND_5E_SRD_RULES_PREVIEW_VERSION,
  DND_5E_SRD_VERSION,
  dnd5eSrdAdvancementAlwaysPrepared,
  dnd5eSrdClassSpellGrantData,
  dnd5eSrdManagedDataRecord,
  dnd5eSrdCompendium,
  formatDnd5eSrdManagedDataError,
  parseDnd5eSrdActorManagedData,
  parseDnd5eSrdItemManagedData,
  previewDnd5eSrdRules,
  assessDnd5eSrdActorRepairs,
  assessDnd5eSrdItemRepairs,
  previewDnd5eSrdActorRepairs,
  previewDnd5eSrdItemRepairs,
  validateDnd5eSrdActor,
  validateDnd5eSrdItem
} from "./index.js";

const actor: Actor = {
  id: "act_preview",
  campaignId: "camp_preview",
  systemId: "dnd-5e-srd",
  ownerUserId: "usr_player",
  type: "character",
  name: "Preview Fighter",
  data: {
    ruleset: "SRD 5.2.1",
    class: "Fighter",
    level: 1,
    attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10 },
    hp: { current: 12, max: 12 },
    hitDice: { current: 1, max: 1, size: "d10" },
    conditions: [],
    homebrew: { untouched: true }
  },
  permissions: {},
  createdAt: "2026-07-13T00:00:00.000Z",
  updatedAt: "2026-07-13T00:00:00.000Z"
};

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}

describe("versioned D&D validation", () => {
  it("reports precise paths and versions without repairing or rejecting unknown fields", () => {
    const invalid = deepFreeze({
      ...actor,
      data: {
        ...actor.data,
        ruleset: "Homebrew 1",
        hp: { current: 15, max: 12 },
        mysterySubsystem: { mode: "keep-me" }
      }
    });
    const before = JSON.stringify(invalid);
    const report = validateDnd5eSrdActor(invalid);

    expect(report).toEqual(expect.objectContaining({
      entityKind: "actor",
      entityId: actor.id,
      rulesVersion: DND_5E_SRD_VERSION,
      schemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
      valid: false
    }));
    expect(report.issues).toContainEqual(expect.objectContaining({ path: "/data/hp/current", severity: "error", code: "rules.pool_above_maximum" }));
    expect(report.issues).toContainEqual(expect.objectContaining({ path: "/data/ruleset", severity: "warning", code: "rules.version_mismatch" }));
    expect(report.issues.some((entry) => entry.path.includes("mysterySubsystem"))).toBe(false);
    expect(JSON.stringify(invalid)).toBe(before);
  });

  it("validates known item fields but preserves homebrew item data", () => {
    const item: Item = deepFreeze({
      id: "itm_preview",
      campaignId: actor.campaignId,
      actorId: actor.id,
      systemId: actor.systemId,
      type: "weapon",
      name: "Odd Blade",
      data: { quantity: 1, equipped: true, damageType: "moonlight", homebrewRule: { keep: true } },
      createdAt: actor.createdAt,
      updatedAt: actor.updatedAt
    });
    const report = validateDnd5eSrdItem(item);
    expect(report).toEqual(expect.objectContaining({ schemaVersion: DND_5E_SRD_ITEM_SCHEMA_VERSION, valid: true }));
    expect(report.issues).toEqual([expect.objectContaining({ path: "/data/damageType", severity: "warning", code: "rules.homebrew_damage_type" })]);
    expect(item.data.homebrewRule).toEqual({ keep: true });
  });
});

describe("typed managed D&D subroot views", () => {
  it("migrates a legacy flat actor into a deterministic current view without dropping homebrew fields", () => {
    const legacy = deepFreeze({
      ...actor,
      data: {
        ...actor.data,
        classes: [{ class: "Fighter", level: 1, homebrewProgression: "keep" }],
        temporaryHitPoints: { current: 3, source: "ancestral ward" },
        resources: { secondWind: { current: 1, max: 1, recovery: "short" }, homebrewClock: { segments: 6 } },
        mysterySubsystem: { mode: "keep-me" }
      }
    });

    const first = parseDnd5eSrdActorManagedData(legacy);
    const second = parseDnd5eSrdActorManagedData(legacy);
    expect(first).toEqual(second);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error(formatDnd5eSrdManagedDataError(first));
    expect(first.value).toEqual(expect.objectContaining({
      source: expect.objectContaining({ sourceSchemaVersion: "legacy-unversioned", schemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION }),
      migration: { from: "legacy-unversioned", to: DND_5E_SRD_ACTOR_SCHEMA_VERSION, lossless: true }
    }));
    expect(first.value.data.classes).toEqual([{ class: "Fighter", level: 1, homebrewProgression: "keep" }]);
    expect(first.value.data.mysterySubsystem).toEqual({ mode: "keep-me" });
    expect(dnd5eSrdManagedDataRecord(first.value)).toEqual(legacy.data);
    expect(dnd5eSrdManagedDataRecord(first.value)).not.toBe(legacy.data);
  });

  it("returns sourced structural errors while preserving valid custom item values", () => {
    const malformed = deepFreeze({
      ...actor,
      data: { hp: { current: "many", max: 12 }, resources: { rage: { current: 3, max: 2 } }, homebrew: { untouched: true } }
    });
    const actorResult = parseDnd5eSrdActorManagedData(malformed as unknown as Actor);
    expect(actorResult.ok).toBe(false);
    if (actorResult.ok) throw new Error("Expected malformed managed actor data to fail");
    expect(actorResult.source).toEqual(expect.objectContaining({ entityKind: "actor", entityId: actor.id, rulesVersion: DND_5E_SRD_VERSION }));
    expect(actorResult.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "/data/hp/current", code: "schema.integer" }),
      expect.objectContaining({ path: "/data/resources/rage/current", code: "rules.pool_above_maximum" })
    ]));
    expect(formatDnd5eSrdManagedDataError(actorResult)).toContain("/data/hp/current (schema.integer)");

    const customItem = deepFreeze({
      id: "itm_homebrew",
      campaignId: actor.campaignId,
      actorId: actor.id,
      systemId: actor.systemId,
      type: "weapon",
      name: "Moon Blade",
      data: { quantity: 1, mastery: "orbit", damageType: "moonlight", homebrewRule: { preserved: true } },
      createdAt: actor.createdAt,
      updatedAt: actor.updatedAt
    } satisfies Item);
    const itemResult = parseDnd5eSrdItemManagedData(customItem);
    expect(itemResult.ok).toBe(true);
    if (!itemResult.ok) throw new Error(formatDnd5eSrdManagedDataError(itemResult));
    expect(itemResult.value.data.homebrewRule).toEqual({ preserved: true });
    expect(itemResult.value.warnings).toContainEqual(expect.objectContaining({ code: "rules.homebrew_damage_type" }));
  });
});

describe("reversible D&D repair previews", () => {
  it("proposes only deterministic actor repairs and preserves every unknown field", () => {
    const { ruleset: _ruleset, ...dataWithoutRuleset } = actor.data;
    const invalid = deepFreeze({
      ...actor,
      data: {
        ...dataWithoutRuleset,
        hp: { current: 15, max: 12 },
        hitDice: { current: 3, max: 1, size: "d10" },
        mysterySubsystem: { mode: "keep-me", nested: [1, 2, 3] }
      }
    });
    const before = JSON.stringify(invalid);
    const first = previewDnd5eSrdActorRepairs(invalid);
    const second = previewDnd5eSrdActorRepairs(invalid);
    const assessment = assessDnd5eSrdActorRepairs(invalid);
    expect(assessment.validation).toEqual(validateDnd5eSrdActor(invalid));
    expect(assessment.validation.valid).toBe(false);
    expect(assessment.repairPreview).toEqual(first);
    expect(assessment.repairPreview.manualIssues).toEqual([]);
    assessment.repairPreview.candidates[0]!.issue.message = "Edited in the preview";
    expect(assessment.validation).toEqual(validateDnd5eSrdActor(invalid));

    expect(first).toEqual(second);
    expect(first).toEqual(expect.objectContaining({
      previewVersion: DND_5E_SRD_REPAIR_PREVIEW_VERSION,
      entityKind: "actor",
      status: "changes_available",
      readOnly: true,
      manualIssues: []
    }));
    expect(first.candidates.map((candidate) => candidate.path)).toEqual([
      "/data/hitDice/current",
      "/data/hp/current",
      "/data/ruleset"
    ]);
    expect(first.candidates).toContainEqual(expect.objectContaining({
      path: "/data/hp/current",
      operation: "replace",
      before: 15,
      after: 12,
      application: "confirmation_required",
      inverse: { operation: "replace", path: "/data/hp/current", before: 12, after: 15 }
    }));
    expect(first.candidates).toContainEqual(expect.objectContaining({
      path: "/data/ruleset",
      operation: "add",
      after: DND_5E_SRD_VERSION,
      inverse: { operation: "remove", path: "/data/ruleset", before: DND_5E_SRD_VERSION }
    }));
    expect(first.proposedEntity?.data).toEqual(expect.objectContaining({
      ruleset: DND_5E_SRD_VERSION,
      hp: { current: 12, max: 12 },
      hitDice: { current: 1, max: 1, size: "d10" },
      mysterySubsystem: { mode: "keep-me", nested: [1, 2, 3] }
    }));
    expect(JSON.stringify(invalid)).toBe(before);
  });

  it("repairs an always-prepared contradiction but leaves intent-sensitive values manual", () => {
    const item = deepFreeze({
      id: "itm_spell",
      campaignId: actor.campaignId,
      actorId: actor.id,
      systemId: actor.systemId,
      type: "spell",
      name: "Blessing",
      data: { prepared: false, alwaysPrepared: true, homebrewCasting: { keep: true } },
      createdAt: actor.createdAt,
      updatedAt: actor.updatedAt
    } satisfies Item);
    const preview = previewDnd5eSrdItemRepairs(item);
    const assessment = assessDnd5eSrdItemRepairs(item);
    expect(assessment).toEqual({ validation: validateDnd5eSrdItem(item), repairPreview: preview });
    expect(assessment.validation.issues).toContainEqual(expect.objectContaining({ code: "rules.always_prepared" }));
    expect(preview.candidates).toEqual([
      expect.objectContaining({ path: "/data/prepared", before: false, after: true })
    ]);
    expect(preview.proposedEntity?.data).toEqual({ prepared: true, alwaysPrepared: true, homebrewCasting: { keep: true } });
    expect(preview.manualIssues).toEqual([]);

    const ambiguous = deepFreeze({
      ...actor,
      data: { ...actor.data, ruleset: "Homebrew 1", attributes: { ...actor.data.attributes as Record<string, unknown>, strength: 31 } }
    });
    const ambiguousPreview = previewDnd5eSrdActorRepairs(ambiguous);
    const unchanged = assessDnd5eSrdActorRepairs(ambiguous);
    expect(unchanged.repairPreview).toEqual(ambiguousPreview);
    unchanged.validation.issues[0]!.message = "Changed outside the SDK";
    expect(unchanged.repairPreview.manualIssues).toEqual(ambiguousPreview.manualIssues);
    expect(ambiguousPreview.status).toBe("no_changes");
    expect(ambiguousPreview.candidates).toEqual([]);
    expect(ambiguousPreview.manualIssues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "/data/ruleset", code: "rules.version_mismatch" }),
      expect.objectContaining({ path: "/data/attributes/strength", code: "schema.maximum" })
    ]));
  });
});

describe("pure D&D rules previews", () => {
  it("returns a deterministic fixed advancement diff and declares rolled HP needs", () => {
    const input = deepFreeze({ operation: "advancement" as const, actor, hitPointMode: "fixed" as const, weaponMasteryChoices: ["longsword", "longbow", "maul"] });
    const first = previewDnd5eSrdRules(input);
    const second = previewDnd5eSrdRules(input);

    expect(first).toEqual(second);
    expect(first).toEqual(expect.objectContaining({
      previewVersion: DND_5E_SRD_RULES_PREVIEW_VERSION,
      status: "ready",
      serverRolls: []
    }));
    expect(first.proposedData).toEqual(expect.objectContaining({ level: 2, hp: { current: 20, max: 20 }, homebrew: { untouched: true } }));
    expect(first.changes).toContainEqual(expect.objectContaining({
      path: "/level",
      operation: "replace",
      before: 1,
      after: 2,
      source: { systemId: "dnd-5e-srd", rulesVersion: "SRD 5.2.1", schemaVersion: "1.0.0", rule: "advancement" }
    }));
    expect(first.changes).toContainEqual(expect.objectContaining({ path: "/hp/current", operation: "replace", before: 12, after: 20 }));

    const rollNeeded = previewDnd5eSrdRules({ operation: "advancement", actor, hitPointMode: "roll", weaponMasteryChoices: ["longsword", "longbow", "maul"] });
    expect(rollNeeded.status).toBe("blocked");
    expect(rollNeeded.serverRolls).toEqual([{ id: "advancement.hit-points", path: "/hitPointRoll", formula: "1d10", reason: "Roll Fighter Hit Points on the server." }]);
    expect(rollNeeded.proposedData).toBeUndefined();

    const explicitPrimary = previewDnd5eSrdRules({ operation: "advancement", actor, hitPointMode: "fixed", className: "fighter", weaponMasteryChoices: ["longsword", "longbow", "maul"] });
    expect(explicitPrimary.status).toBe("ready");
    expect(explicitPrimary.proposedData?.level).toBe(2);
  });

  it("requires complete spell choices for every supported spellcasting advancement", () => {
    const castingClasses = ["Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"] as const;
    for (const className of castingClasses) {
      const caster: Actor = {
        ...actor,
        id: `act_preview_required_${className.toLowerCase()}`,
        data: { ...actor.data, class: className, level: 1 }
      };
      const preview = previewDnd5eSrdRules({
        operation: "advancement",
        actor: caster,
        hitPointMode: "fixed",
        ...(["Paladin", "Ranger"].includes(className) ? { weaponMasteryChoices: ["longsword", "shortsword"] } : {})
      });
      expect(preview.status, className).toBe("blocked");
      expect(preview.blockers, className).toContainEqual(expect.objectContaining({
        path: "/classPreparedSpellChoices",
        code: "rules.choice_required"
      }));
      if (className === "Wizard") {
        expect(preview.blockers).toContainEqual(expect.objectContaining({ path: "/wizardSpellbookAdditions", code: "rules.choice_required" }));
      }
      expect(preview.proposedData).toBeUndefined();
    }
  });

  it("requires six spellbook spells and four prepared spells on a first Wizard level, including multiclass entry", () => {
    const wizardSpellIds = dnd5eSrdCompendium().flatMap((entry) => {
      const classes = Array.isArray(entry.data.classes) ? entry.data.classes : [];
      return entry.type === "spell" && entry.data.level === 1 && classes.some((value) => typeof value === "string" && value.toLowerCase() === "wizard") ? [entry.id] : [];
    });
    const fighter: Actor = {
      ...actor,
      id: "act_preview_fighter_wizard",
      data: {
        ...actor.data,
        attributes: { ...(actor.data.attributes as Record<string, unknown>), intelligence: 14 }
      }
    };
    const selectedSpellbook = wizardSpellIds.slice(0, 6);
    const preview = previewDnd5eSrdRules({
      operation: "advancement",
      actor: fighter,
      className: "Wizard",
      hitPointMode: "fixed",
      wizardSpellbookAdditions: selectedSpellbook,
      classPreparedSpellChoices: selectedSpellbook.slice(0, 4)
    });

    expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
    expect(preview.details?.spellAdvancement).toEqual(expect.objectContaining({
      className: "Wizard",
      classLevel: 1,
      preparedSpellCapacity: 4,
      wizardSpellbookAdditions: selectedSpellbook,
      resultingSpellbookSpellIds: selectedSpellbook
    }));
    expect(preview.proposedData).toEqual(expect.objectContaining({
      level: 2,
      classes: expect.arrayContaining([
        expect.objectContaining({ className: "Fighter", level: 1 }),
        expect.objectContaining({ className: "Wizard", level: 1 })
      ]),
      spellcasting: expect.objectContaining({
        spellbookSpells: selectedSpellbook,
        preparedSpellsByClass: expect.objectContaining({ Wizard: selectedSpellbook.slice(0, 4) })
      })
    }));

    const shortSpellbook = previewDnd5eSrdRules({
      operation: "advancement",
      actor: fighter,
      className: "Wizard",
      hitPointMode: "fixed",
      wizardSpellbookAdditions: selectedSpellbook.slice(0, 2),
      classPreparedSpellChoices: selectedSpellbook.slice(0, 4)
    });
    expect(shortSpellbook.status).toBe("blocked");
    expect(shortSpellbook.blockers).toContainEqual(expect.objectContaining({ path: "/wizardSpellbookAdditions", code: "rules.invalid_count" }));
  });

  it("allows capacity growth plus one known-spell replacement but blocks wholesale Bard, Sorcerer, and Warlock replacement", () => {
    const capacities = {
      Bard: { current: 4, next: 5 },
      Sorcerer: { current: 2, next: 4 },
      Warlock: { current: 2, next: 3 }
    } as const;

    for (const [className, capacity] of Object.entries(capacities) as Array<[keyof typeof capacities, typeof capacities[keyof typeof capacities]]>) {
      const classSpellIds = dnd5eSrdCompendium().flatMap((entry) => {
        const classes = Array.isArray(entry.data.classes) ? entry.data.classes : [];
        return entry.type === "spell" && entry.data.level === 1 && classes.some((value) => typeof value === "string" && value.toLowerCase() === className.toLowerCase()) ? [entry.id] : [];
      });
      const currentSpellIds = classSpellIds.slice(0, capacity.current);
      const newSpellIds = classSpellIds.slice(capacity.current);
      const growth = capacity.next - capacity.current;
      const allowedSpellIds = [...currentSpellIds.slice(1), ...newSpellIds.slice(0, growth + 1)];
      const wholesaleSpellIds = newSpellIds.slice(0, capacity.next);
      const caster: Actor = {
        ...actor,
        id: `act_preview_replacement_${className.toLowerCase()}`,
        data: {
          ...actor.data,
          class: className,
          level: 1,
          spellcasting: { className, preparedSpells: currentSpellIds }
        }
      };

      const allowed = previewDnd5eSrdRules({
        operation: "advancement",
        actor: caster,
        hitPointMode: "fixed",
        classPreparedSpellChoices: allowedSpellIds
      });
      expect(allowed.status, `${className}: ${JSON.stringify(allowed.blockers)}`).toBe("ready");

      const wholesale = previewDnd5eSrdRules({
        operation: "advancement",
        actor: caster,
        hitPointMode: "fixed",
        classPreparedSpellChoices: wholesaleSpellIds
      });
      expect(wholesale.status, className).toBe("blocked");
      expect(wholesale.blockers, className).toContainEqual(expect.objectContaining({
        path: "/classPreparedSpellChoices",
        code: "rules.spell_replacement_limit"
      }));
    }
  });

  it("scopes verified class features by casting ability and retains unscoped older grants and other sources", () => {
    const id = "speak-with-animals";
    const caster = deepFreeze({ ...actor, data: { ...actor.data, class: "Druid",
      spellcasting: { alwaysPreparedSpells: [id, "color-spray"] }
    } });
    const feature: Item = { id: "feature", name: "Speak with Animals", type: "spell", actorId: actor.id,
      campaignId: actor.campaignId, createdAt: actor.createdAt, updatedAt: actor.updatedAt, systemId: actor.systemId,
      data: { level: 1, ...dnd5eSrdClassSpellGrantData({
        compendiumEntryId: id, className: "Druid", selectedAtLevel: 1, alwaysPrepared: true, prepared: true
      }) } };
    const grants = (items: Item[]) => dnd5eSrdAdvancementAlwaysPrepared(caster, items, "charisma");
    expect(grants([feature])).toEqual(new Set(["color-spray"]));
    expect(dnd5eSrdAdvancementAlwaysPrepared(caster, [feature], "wisdom").has(id)).toBe(true);
    expect(grants([]).has(id)).toBe(true);
    expect(grants([{ ...feature, actorId: "another" }]).has(id)).toBe(true);
    expect(grants([{ ...feature, data: { ...feature.data, spellSources: [] } }]).has(id)).toBe(true);
    const gift = { ...feature, id: "gift", data: { compendiumId: id, alwaysPrepared: true, spellcastingAbility: "charisma" } };
    expect(grants([gift, feature]).has(id)).toBe(true);
    expect(grants([feature, gift]).has(id)).toBe(true);
  });

  it("reviews canonical Wizard spellbook learning and complete prepared lists at each level", () => {
    const wizard: Actor = {
      ...actor,
      id: "act_preview_wizard",
      name: "Preview Wizard",
      data: {
        ...actor.data,
        class: "Wizard",
        level: 1,
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 18, wisdom: 12, charisma: 10 },
        hp: { current: 8, max: 8 },
        hitDice: { current: 1, max: 1, size: "d6" },
        spellcasting: {
          className: "Wizard",
          preparedSpellCapacity: 4,
          preparedSpellCapacityLevel: 1,
          preparedSpells: ["burning-hands", "detect-magic", "magic-missile", "shield"],
          spellbookSpells: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"],
          changeTiming: "long-rest"
        }
      }
    };
    const levelTwo = previewDnd5eSrdRules({
      operation: "advancement",
      actor: wizard,
      hitPointMode: "fixed",
      wizardSpellbookAdditions: ["disguise-self", "find-familiar"],
      classPreparedSpellChoices: ["alarm", "burning-hands", "charm-person", "magic-missile", "shield"],
      serverAlwaysPreparedSpellIds: ["detect-magic"]
    });

    expect(levelTwo.status, JSON.stringify(levelTwo.blockers)).toBe("ready");
    expect(levelTwo.proposedData?.spellcasting).toEqual(expect.objectContaining({
      preparedSpellCapacity: 5,
      preparedSpellCapacityLevel: 2,
      preparedSpells: ["alarm", "burning-hands", "charm-person", "magic-missile", "shield"],
      spellbookSpells: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield", "disguise-self", "find-familiar"]
    }));
    expect(levelTwo.details?.spellAdvancement).toEqual(expect.objectContaining({
      className: "Wizard",
      classLevel: 2,
      maxSpellLevel: 1,
      preparedSpellCapacity: 5,
      wizardSpellbookAdditions: ["disguise-self", "find-familiar"]
    }));

    const levelThreeActor: Actor = { ...wizard, data: levelTwo.proposedData! };
    const levelThree = previewDnd5eSrdRules({
      operation: "advancement",
      actor: levelThreeActor,
      hitPointMode: "fixed",
      subclassId: "evoker",
      wizardSpellbookAdditions: ["scorching-ray", "web"],
      classPreparedSpellChoices: ["burning-hands", "magic-missile", "shield", "disguise-self", "scorching-ray", "web"],
      serverAlwaysPreparedSpellIds: ["detect-magic"]
    });
    expect(levelThree.status, JSON.stringify(levelThree.blockers)).toBe("ready");
    expect(levelThree.proposedData?.spellcasting).toEqual(expect.objectContaining({ preparedSpellCapacity: 6, preparedSpellCapacityLevel: 3 }));
    expect((levelThree.details?.spellAdvancement as Record<string, unknown>).maxSpellLevel).toBe(2);

    const forged = previewDnd5eSrdRules({
      operation: "advancement",
      actor: wizard,
      hitPointMode: "fixed",
      wizardSpellbookAdditions: ["alarm", "web"],
      classPreparedSpellChoices: ["detect-magic", "guiding-bolt", "alarm", "alarm", "shield"],
      serverAlwaysPreparedSpellIds: ["detect-magic"]
    });
    expect(forged.status).toBe("blocked");
    expect(forged.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "/wizardSpellbookAdditions/0", code: "rules.spell_already_known" }),
      expect.objectContaining({ path: "/wizardSpellbookAdditions/1", code: "rules.spell_level_unavailable" }),
      expect.objectContaining({ path: "/classPreparedSpellChoices", code: "rules.duplicate_spell" }),
      expect.objectContaining({ path: "/classPreparedSpellChoices/0", code: "rules.always_prepared_excluded" }),
      expect.objectContaining({ path: "/classPreparedSpellChoices/1", code: "rules.outside_class_list" })
    ]));
    expect(forged.proposedData).toBeUndefined();
  });

  it("fills a Cleric's reviewed class preparation capacity from canonical accessible spells", () => {
    const cleric: Actor = {
      ...actor,
      id: "act_preview_cleric",
      name: "Preview Cleric",
      data: {
        ...actor.data,
        class: "Cleric",
        level: 1,
        attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 18, charisma: 10 },
        hp: { current: 10, max: 10 },
        hitDice: { current: 1, max: 1, size: "d8" },
        spellcasting: { className: "Cleric", preparedSpellCapacity: 4, preparedSpellCapacityLevel: 1, preparedSpells: ["bless", "command", "cure-wounds", "healing-word"], changeTiming: "long-rest" }
      }
    };
    const preview = previewDnd5eSrdRules({
      operation: "advancement",
      actor: cleric,
      hitPointMode: "fixed",
      classPreparedSpellChoices: ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt"]
    });
    expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
    expect(preview.proposedData?.spellcasting).toEqual(expect.objectContaining({ preparedSpellCapacity: 5, preparedSpellCapacityLevel: 2, preparedSpells: ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt"] }));
    expect(preview.details?.spellAdvancement).toEqual(expect.objectContaining({ className: "Cleric", materializedSpellIds: ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt"] }));
  });

  it("rejects both equipment and unknown IDs when validating prepared spells", () => {
    const preview = previewDnd5eSrdRules({
      operation: "advancement",
      actor: { ...actor, data: { ...actor.data, class: "Cleric" } },
      hitPointMode: "fixed",
      classPreparedSpellChoices: ["bless", "command", "cure-wounds", "dagger", "missing-spell"]
    });
    expect(preview.status).toBe("blocked");
    expect(preview.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "/classPreparedSpellChoices/3", code: "rules.unknown_spell" }),
      expect.objectContaining({ path: "/classPreparedSpellChoices/4", code: "rules.unknown_spell" })
    ]));
  });

  it("validates attributed spell advancement for every SRD spellcasting class", () => {
    const abilities = {
      Bard: "charisma",
      Cleric: "wisdom",
      Druid: "wisdom",
      Paladin: "charisma",
      Ranger: "wisdom",
      Sorcerer: "charisma",
      Warlock: "charisma",
      Wizard: "intelligence"
    } as const;
    const capacities = { Bard: 5, Cleric: 5, Druid: 5, Paladin: 3, Ranger: 3, Sorcerer: 4, Warlock: 3, Wizard: 5 } as const;
    const spells = dnd5eSrdCompendium().filter((entry) => entry.type === "spell" && entry.data.level === 1);

    for (const [className, ability] of Object.entries(abilities) as Array<[keyof typeof abilities, typeof abilities[keyof typeof abilities]]>) {
      const classSpells = spells.filter((entry) => Array.isArray(entry.data.classes) && entry.data.classes.some((candidate) => typeof candidate === "string" && candidate.toLowerCase() === className.toLowerCase()));
      expect(classSpells.length, className).toBeGreaterThanOrEqual(className === "Wizard" ? 8 : capacities[className]);
      const existingBook = className === "Wizard" ? classSpells.slice(0, 6).map((entry) => entry.id) : [];
      const additions = className === "Wizard" ? classSpells.slice(6, 8).map((entry) => entry.id) : undefined;
      const available = className === "Wizard" ? [...existingBook, ...additions!] : classSpells.map((entry) => entry.id);
      const bonus = className === "Ranger" ? ["hunters-mark"] : className === "Druid" ? ["speak-with-animals"] : [];
      const prepared = available.filter((id) => !bonus.includes(id)).slice(0, capacities[className]);
      const caster: Actor = {
        ...actor,
        id: `act_preview_${className.toLowerCase()}`,
        name: `Preview ${className}`,
        data: {
          ...actor.data,
          class: className,
          level: 1,
          spellcasting: { className, spellbookSpells: existingBook, preparedSpells: prepared.slice(0, Math.max(0, prepared.length - 1)) }
        }
      };
      const preview = previewDnd5eSrdRules({
        operation: "advancement",
        actor: caster,
        hitPointMode: "fixed",
        classPreparedSpellChoices: prepared,
        ...(["Paladin", "Ranger"].includes(className) ? { weaponMasteryChoices: ["longsword", "shortsword"] } : {}),
        ...(additions ? { wizardSpellbookAdditions: additions } : {})
      });
      expect(preview.status, `${className}: ${JSON.stringify(preview.blockers)}`).toBe("ready");
      expect(preview.details?.spellAdvancement).toEqual(expect.objectContaining({
        className,
        classLevel: 2,
        spellcastingAbility: ability,
        preparedSpellCapacity: capacities[className]
      }));
      const plan = preview.details!.spellAdvancement as { spellGrants: Array<{ compendiumEntryId: string; itemData: Record<string, unknown> }> };
      expect(plan.spellGrants.length, className).toBe(className === "Wizard" ? 8 : capacities[className] + bonus.length);
      expect(plan.spellGrants.filter(({ itemData }) => itemData.alwaysPrepared).map(({ compendiumEntryId }) => compendiumEntryId)).toEqual(bonus);
      expect(plan.spellGrants.filter(({ itemData }) => itemData.prepared && !itemData.alwaysPrepared)).toHaveLength(capacities[className]);
      expect(plan.spellGrants).toEqual(expect.arrayContaining([
        expect.objectContaining({ itemData: expect.objectContaining({ spellcastingClass: className, spellcastingAbility: ability, preparedForClass: className }) })
      ]));
    }
  });

  it("keeps multiclass prepared lists and casting abilities partitioned by granting class", () => {
    const wizardSpells = dnd5eSrdCompendium().filter((entry) => entry.type === "spell" && entry.data.level === 1 && Array.isArray(entry.data.classes) && entry.data.classes.includes("wizard"));
    const existingBook = wizardSpells.slice(0, 6).map((entry) => entry.id);
    const additions = wizardSpells.slice(6, 8).map((entry) => entry.id);
    const multiclass: Actor = {
      ...actor,
      id: "act_preview_multiclass_spells",
      data: {
        ...actor.data,
        class: "Bard",
        level: 2,
        attributes: { strength: 10, dexterity: 14, constitution: 14, intelligence: 16, wisdom: 10, charisma: 16 },
        classes: [{ className: "Bard", level: 1 }, { className: "Wizard", level: 1 }],
        spellcasting: {
          preparedSpellsByClass: { Bard: ["healing-word"] },
          spellcastingAbilityByClass: { Bard: "charisma" },
          spellbookSpells: existingBook
        }
      }
    };
    const preview = previewDnd5eSrdRules({
      operation: "advancement",
      actor: multiclass,
      className: "Wizard",
      hitPointMode: "fixed",
      wizardSpellbookAdditions: additions,
      classPreparedSpellChoices: [...existingBook, ...additions].slice(0, 5)
    });
    expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
    expect(preview.proposedData?.spellcasting).toEqual(expect.objectContaining({
      preparedSpellsByClass: expect.objectContaining({ Bard: ["healing-word"], Wizard: [...existingBook, ...additions].slice(0, 5) }),
      spellcastingAbilityByClass: expect.objectContaining({ Bard: "charisma", Wizard: "intelligence" }),
      preparedSpellCapacityByClass: expect.objectContaining({ Wizard: { classLevel: 2, capacity: 5 } })
    }));
    expect((preview.proposedData?.spellcasting as Record<string, unknown>).preparedSpells).toBeUndefined();
  });

  it("blocks a missing advancement choice and previews an explicit ASI", () => {
    const levelThree: Actor = {
      ...actor,
      data: {
        ...actor.data,
        level: 3,
        subclass: "Champion",
        subclasses: { Fighter: "champion" },
        hp: { current: 28, max: 28 },
        hitDice: { current: 3, max: 3, size: "d10" }
      }
    };
    const missing = previewDnd5eSrdRules({ operation: "advancement", actor: levelThree, hitPointMode: "fixed" });
    expect(missing.status).toBe("blocked");
    expect(missing.blockers).toContainEqual(expect.objectContaining({ path: "/featId", code: "rules.choice_required" }));
    expect(missing.blockers).toContainEqual(expect.objectContaining({ path: "/weaponMasteryChoices", code: "rules.choice_required" }));

    const chosen = previewDnd5eSrdRules({
      operation: "advancement",
      actor: levelThree,
      hitPointMode: "fixed",
      featId: "ability-score-improvement",
      abilityChoices: { strength: 2 },
      weaponMasteryChoices: ["longsword", "longbow", "maul", "rapier"]
    });
    expect(chosen.status).toBe("ready");
    expect(chosen.proposedData?.attributes).toEqual(expect.objectContaining({ strength: 18 }));
    expect(chosen.proposedData?.feats).toContain("ability-score-improvement");
  });

  it("declares Short Rest rolls and previews only explicit server results", () => {
    const wounded = deepFreeze({ ...actor, data: { ...actor.data, hp: { current: 3, max: 12 } } });
    const before = JSON.stringify(wounded);
    const rollNeeded = previewDnd5eSrdRules({ operation: "rest", actor: wounded, restType: "short", hitDice: [{}] });
    expect(rollNeeded.status).toBe("blocked");
    expect(rollNeeded.serverRolls).toEqual([{ id: "rest.hit-die.0", path: "/hitDice/0/roll", formula: "1d10", reason: "Roll the selected Fighter Hit Point Die on the server." }]);

    const preview = previewDnd5eSrdRules({ operation: "rest", actor: wounded, restType: "short", hitDice: [{ roll: 6 }] });
    expect(preview.status).toBe("ready");
    expect(preview.proposedData).toEqual(expect.objectContaining({ hp: { current: 11, max: 12 }, hitDice: { current: 0, max: 1, size: "d10" }, homebrew: { untouched: true } }));
    expect(preview.details?.recovered).toEqual(expect.objectContaining({ hp: 8, hitDiceSpent: 1 }));
    expect(JSON.stringify(wounded)).toBe(before);
  });

  it("previews one typed component with defenses and blocks manual or unresolved rolls", () => {
    const target = deepFreeze({ ...actor, data: { ...actor.data, hp: { current: 20, max: 20 }, temporaryHitPoints: 3, resistances: ["fire"] } });
    const request = { operation: "typed-damage" as const, actor: target, amount: 10, damageType: "fire" };
    const preview = previewDnd5eSrdRules(request);
    expect(preview).toEqual(previewDnd5eSrdRules(request));
    expect(preview.status).toBe("ready");
    expect(preview.details?.effects).toEqual([expect.objectContaining({ type: "damage", damageType: "fire", amount: 5, resistance: ["fire"] })]);
    expect(preview.proposedData).toEqual(expect.objectContaining({ hp: { current: 18, max: 20 }, temporaryHitPoints: 0 }));

    const multi = previewDnd5eSrdRules({ operation: "typed-damage", actor: target, amount: 10, damageType: ["fire", "cold"] });
    expect(multi.status).toBe("blocked");
    expect(multi.blockers).toContainEqual(expect.objectContaining({ path: "/damageType", code: "rules.manual_resolution_required" }));
    expect(multi.proposedData).toBeUndefined();

    const roll = previewDnd5eSrdRules({ operation: "typed-damage", actor: target, formula: "2d6", damageType: "fire" });
    expect(roll.status).toBe("blocked");
    expect(roll.serverRolls).toEqual([{ id: "damage.total", path: "/amount", formula: "2d6", reason: "Roll the damage total on the server before previewing its effects." }]);
  });

  it("applies two failed Death Saves when reviewed damage is a critical hit against a character at 0 HP", () => {
    const unconscious = deepFreeze({
      ...actor,
      data: {
        ...actor.data,
        hp: { current: 0, max: 12 },
        conditions: [{ id: "unconscious" }],
        deathSaves: { successes: 1, failures: 0 },
        lifeState: "unconscious"
      }
    });

    for (const damage of [
      { amount: 1, damageType: "slashing" },
      { components: [{ amount: 1, damageType: "slashing" }] }
    ]) {
      const preview = previewDnd5eSrdRules({ operation: "typed-damage", actor: unconscious, criticalHit: true, ...damage });
      expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
      expect(preview.proposedData).toEqual(expect.objectContaining({
        hp: { current: 0, max: 12 },
        deathSaves: { successes: 1, failures: 2 },
        lifeState: "unconscious"
      }));
      expect(preview.details).toEqual(expect.objectContaining({ criticalHit: true }));
    }

    const ordinary = previewDnd5eSrdRules({ operation: "typed-damage", actor: unconscious, amount: 1, damageType: "slashing" });
    expect(ordinary.proposedData?.deathSaves).toEqual({ successes: 1, failures: 1 });
  });

  it("marks an unresolved concentration save as blocking while retaining the proposed diff", () => {
    const concentrating: Actor = {
      ...actor,
      data: {
        ...actor.data,
        hp: { current: 20, max: 20 },
        rulesEngine: { concentration: { rollId: "spell-bless", label: "Bless", sourceActorId: actor.id, targetActorIds: [] } }
      }
    };
    const preview = previewDnd5eSrdRules({ operation: "typed-damage", actor: concentrating, amount: 8, damageType: "slashing" });
    expect(preview.status).toBe("blocked");
    expect(preview.blockers).toContainEqual(expect.objectContaining({ code: "rules.save_required" }));
    expect(preview.proposedData).toEqual(expect.objectContaining({ hp: { current: 12, max: 20 } }));

    const mixed = previewDnd5eSrdRules({
      operation: "typed-damage", actor: concentrating,
      components: [{ amount: 5, damageType: "slashing" }, { amount: 3, damageType: "cold" }]
    });
    expect(mixed.status).toBe("blocked");
    expect(mixed.blockers).toEqual(preview.blockers);
    expect(mixed.proposedData).toEqual(preview.proposedData);
    expect(mixed.details?.pendingSaves).toEqual([expect.objectContaining({ ability: "constitution", dc: 10 })]);
    const check = { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt, dc: 10, damage: 8 };
    expect(mixed.details?.concentrationCheck).toEqual({ ...check, passed: false });
    for (const hit of [{ amount: 8, damageType: "slashing" }, { components: [{ amount: 5, damageType: "slashing" }, { amount: 3, damageType: "cold" }] }]) {
      const input = { operation: "typed-damage" as const, actor: concentrating, ...hit, successfulConcentrationSave: check };
      const reviewed = previewDnd5eSrdRules(input);
      expect(reviewed.status).toBe("ready");
      expect(reviewed.proposedData).toEqual(preview.proposedData);
      expect(reviewed.details).toMatchObject({ pendingSaves: [], concentrationCheck: { ...check, passed: true } });
      for (const mismatch of [{ actorId: "another" }, { expectedActorUpdatedAt: "stale" }, { dc: 11 }, { damage: 9 }]) {
        const changed = previewDnd5eSrdRules({ ...input, successfulConcentrationSave: { ...check, ...mismatch } });
        expect(changed.status).toBe("blocked");
        expect(changed.blockers).toContainEqual(expect.objectContaining({ code: "rules.concentration_check_changed" }));
      }
    }
  });

  it("uses one post-defense DC before temporary HP and never accepts a save to prevent automatic concentration loss", () => {
    const concentrating = deepFreeze({ ...actor, data: { ...actor.data, hp: { current: 40, max: 40 },
      temporaryHitPoints: 12, resistances: ["fire"], rulesEngine: { concentration: { rollId: "spell-bless" } } } });
    const hit = { operation: "typed-damage" as const, actor: concentrating, components: [{ amount: 21, damageType: "fire" }, { amount: 15, damageType: "force" }] };
    const check = { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt, damage: 25, dc: 12 };
    const success = previewDnd5eSrdRules({ ...hit, successfulConcentrationSave: check });
    expect(success.status).toBe("ready");
    expect(success.proposedData).toMatchObject({ hp: { current: 27 }, temporaryHitPoints: 0, rulesEngine: concentrating.data.rulesEngine });
    const down = { ...hit, components: [{ amount: 52, damageType: "cold" }] };
    const automatic = previewDnd5eSrdRules(down);
    expect(automatic.status).toBe("ready");
    expect(automatic.proposedData).not.toHaveProperty("rulesEngine.concentration");
    expect(automatic.details).not.toHaveProperty("concentrationCheck");
    for (const damage of [0, 52]) {
      const forged = previewDnd5eSrdRules({ ...hit, components: [{ amount: damage, damageType: "cold" }],
        successfulConcentrationSave: { ...check, dc: damage ? 26 : 10, damage } });
      expect(forged.status).toBe("blocked");
    }
  });

  it("leaves a stabilized creature alone when all damage components are resisted to zero", () => {
    const stable = deepFreeze({ ...actor, data: { ...actor.data, hp: { current: 0, max: 10 },
      lifeState: "stable", deathSaves: { successes: 2, failures: 1 }, conditions: [{ id: "unconscious" }], resistances: ["fire"] } });
    const response = previewDnd5eSrdRules({
      operation: "typed-damage", actor: stable, criticalHit: true,
      components: [{ amount: 1, damageType: "fire" }, { amount: 0, damageType: "cold" }]
    });
    expect(response.status).toBe("ready");
    expect(response.proposedData).toEqual(stable.data);
    expect(response.changes).toEqual([]);
    expect(response.details?.totalDamage).toBe(0);
  });

  it("bounds malformed runtime inputs as blockers instead of throwing", () => {
    const malformed = [
      { operation: "advancement", actor, hitPointMode: "fixed", className: 42 },
      { operation: "rest", actor, restType: "short", hitDice: { className: "Fighter" } },
      { operation: "typed-damage", actor, amount: 4, damageType: 42 },
      { operation: "typed-damage", actor, amount: 4, damageType: "fire", criticalHit: "yes" }
    ];
    for (const request of malformed) {
      const preview = previewDnd5eSrdRules(request as never);
      expect(preview.status).toBe("blocked");
      expect(preview.blockers).not.toEqual([]);
    }
  });
});
