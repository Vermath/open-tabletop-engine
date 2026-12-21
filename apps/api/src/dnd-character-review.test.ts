import { describe, expect, it } from "vitest";
import type { Actor, Campaign, DndCharacterReviewState, Item } from "@open-tabletop/core";
import {
  applyDnd5eSrdCombatVitals,
  applyDnd5eSrdDamageComponents,
  dnd5eInventoryApplyPatch,
  dnd5eSrdApplyCharacterOrigins,
  dnd5eSrdCharacterTemplate,
  type Dnd5eSrdCharacterOriginOptions,
} from "@open-tabletop/system-sdk";

import {
  DND_CHARACTER_REVIEW_DATA_KEY,
  dndCharacterIsApproved,
  dndCharacterReviewFingerprint,
  dndCharacterReviewPolicy,
  dndCharacterReviewValidation,
} from "./dnd-character-review.js";

const now = "2026-07-13T12:00:00.000Z";

const validFighterOptions: Dnd5eSrdCharacterOriginOptions = {
  backgroundId: "soldier",
  speciesId: "human",
  abilityScoreIncreases: { strength: 2, dexterity: 1 },
  classSkillProficiencies: ["acrobatics", "history"],
  originLanguageChoices: ["common-sign-language", "draconic"],
  classLanguageChoices: [],
  skillProficiency: "perception",
  originFeat: "Skilled",
  skilledProficiencyChoices: ["arcana", "medicine", "herbalism-kit"],
  classEquipmentPackageId: "equipment-b",
  backgroundEquipmentPackageId: "equipment-a",
  backgroundToolProficiencyChoice: "dice-set",
  weaponMasteryChoices: ["greatsword", "longbow", "flail"],
  fightingStyle: "defense",
};

function actor(data: Record<string, unknown>): Actor {
  return {
    id: "act_review",
    campaignId: "camp_review",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_player",
    type: "character",
    name: "Review Fighter",
    data,
    permissions: {},
    createdAt: now,
    updatedAt: now,
  };
}

function campaign(mode?: "optional" | "required"): Campaign {
  return {
    id: "camp_review",
    organizationId: "org_review",
    ownerUserId: "usr_gm",
    name: "Review campaign",
    description: "",
    defaultSystemId: "dnd-5e-srd",
    visibility: "private",
    ...(mode ? { characterReviewPolicy: { mode, updatedAt: now, updatedByUserId: "usr_gm" } } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

function item(data: Record<string, unknown> = {}): Item {
  return {
    id: "itm_review",
    campaignId: "camp_review",
    systemId: "dnd-5e-srd",
    actorId: "act_review",
    type: "weapon",
    name: "Review blade",
    data,
    createdAt: now,
    updatedAt: now,
  };
}

describe("D&D character review evidence", () => {
  it("defaults legacy campaigns to an optional, unconfigured workflow", () => {
    expect(dndCharacterReviewPolicy(campaign())).toEqual({ mode: "optional", configured: false });
    expect(dndCharacterIsApproved(campaign(), actor({ level: 1 }), [])).toBe(true);
    expect(dndCharacterIsApproved(campaign("required"), actor({ level: 1 }), [])).toBe(false);
  });

  it("does not stale approval for volatile play state but does for build changes", () => {
    const reviewedActor = actor({
      level: 1,
      hp: { current: 8, max: 12, temporary: 2 },
      resources: { secondWind: { current: 1, max: 1 } },
      conditions: ["prone"],
    });
    const reviewedItem = item({ quantity: 2, equipped: true, damage: "1d8", properties: ["versatile"] });
    const initial = dndCharacterReviewFingerprint(reviewedActor, [reviewedItem]);

    const afterPlay = structuredClone(reviewedActor);
    (afterPlay.data.hp as Record<string, unknown>).current = 3;
    (afterPlay.data.resources as Record<string, Record<string, unknown>>).secondWind!.current = 0;
    afterPlay.data.conditions = ["poisoned"];
    const afterUseItem = structuredClone(reviewedItem);
    afterUseItem.data.quantity = 1;
    afterUseItem.data.equipped = false;
    expect(dndCharacterReviewFingerprint(afterPlay, [afterUseItem])).toBe(initial);

    const afterBuild = structuredClone(reviewedActor);
    (afterBuild.data.hp as Record<string, unknown>).max = 13;
    expect(dndCharacterReviewFingerprint(afterBuild, [reviewedItem])).not.toBe(initial);
    const redefinedItem = structuredClone(reviewedItem);
    redefinedItem.data.damage = "1d10";
    expect(dndCharacterReviewFingerprint(reviewedActor, [redefinedItem])).not.toBe(initial);
  });

  it("retains approval for ordinary preparation without masking spellbook, capacity, provenance or item changes", () => {
    const casting = { spellbookSpells: ["alarm", "detect-magic"], preparedSpellCapacity: 4 };
    const hero = actor({ level: 1, spellcasting: { ...casting, preparedSpells: ["alarm"] } });
    const alarm = { ...item({ prepared: true, ritual: true, compendiumId: "alarm" }), type: "spell", name: "Alarm" };
    const detect = { ...alarm, id: "detect", name: "Detect Magic", data: { prepared: false, compendiumId: "detect-magic" } };
    const fingerprint = dndCharacterReviewFingerprint(hero, [alarm, detect]);
    const last = { timing: "long-rest", appliedAt: now, appliedByUserId: "usr_player" };
    const prepared = { ...casting, preparedSpells: ["detect-magic"], preparedSpellsByClass: { Wizard: ["detect-magic"] }, lastPreparation: last };
    hero.data[DND_CHARACTER_REVIEW_DATA_KEY] = { id: "approved", version: 1, status: "approved", fingerprint, validation: {} };
    hero.data.spellcasting = prepared;
    alarm.data.prepared = false;
    detect.data.prepared = true;
    expect(dndCharacterIsApproved(campaign("required"), hero, [alarm, detect])).toBe(true);
    expect(dndCharacterIsApproved(campaign("required"), hero, [alarm])).toBe(false);
    expect(dndCharacterIsApproved(campaign("required"), hero, [alarm, detect, { ...detect, id: "new" }])).toBe(false);
    for (const change of [
      { spellbookSpells: ["alarm"] }, { preparedSpellCapacity: 6 }, { lastPreparation: { ...last, extra: 1 } },
      { nested: { preparedSpells: [] } }, { preparedSpellsByClass: { Wizard: [{ bonus: 3 }] } },
    ]) {
      hero.data.spellcasting = { ...prepared, ...change };
      expect(dndCharacterIsApproved(campaign("required"), hero, [alarm, detect])).toBe(false);
    }
    hero.data.spellcasting = prepared;
    hero.data.dnd5eCharacterCreation = { options: { classPreparedSpellChoices: ["detect-magic"] } };
    expect(dndCharacterIsApproved(campaign("required"), hero, [alarm, detect])).toBe(false);
  });

  it("keeps a required approval through the first hit, falling unconscious and being healed", () => {
    const hero = actor({ level: 1, hp: { current: 12, max: 12 } });
    const fingerprint = dndCharacterReviewFingerprint(hero, []);
    hero.data[DND_CHARACTER_REVIEW_DATA_KEY] = { id: "approved", version: 1, status: "approved", fingerprint, validation: {} };
    const hit = (amount: number) => {
      hero.data = applyDnd5eSrdDamageComponents(hero, [], [{ damageType: "fire", amount }], { now }).damaged;
      expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(true);
    };
    hit(1);
    expect(hero.data).toMatchObject({ hp: { current: 11 }, lifeState: "conscious" });
    hit(11);
    expect(hero.data).toMatchObject({ hp: { current: 0 }, lifeState: "unconscious" });
    hero.data = applyDnd5eSrdCombatVitals(hero, { kind: "healing", amount: 5 }).data;
    expect(hero.data).toMatchObject({ hp: { current: 5 }, lifeState: "conscious", defeated: false });
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(true);
    for (const change of [
      { hp: { current: 5, max: 13 } }, { form: "wolf" }, { lifeState: { bonus: 2 } },
      { defeated: "immune" }, { nested: { lifeState: "conscious", defeated: false } },
    ]) {
      expect(dndCharacterIsApproved(campaign("required"), { ...hero, data: { ...hero.data, ...change } }, [])).toBe(false);
    }
  });

  it.each(["temporaryHitPoints", "temporaryHp", "tempHp"])("ignores only the live %s amount on the actor", key => {
    const hero = actor({ level: 1, hp: { current: 12, max: 12 }, [key]: 3 });
    const gear = item();
    const fingerprint = dndCharacterReviewFingerprint(hero, [gear]);
    hero.data[DND_CHARACTER_REVIEW_DATA_KEY] = { id: "approved", version: 1, status: "approved", fingerprint, validation: {} };
    hero.data = applyDnd5eSrdDamageComponents(hero, [], [{ damageType: "fire", amount: 2 }], { now }).damaged;
    expect(hero.data[key]).toBe(1);
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(true);
    hero.data[key] = { current: 2 };
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(true);
    hero.data[key] = { current: 2, max: 9 };
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(false);
    hero.data[key] = 1;
    expect(dndCharacterIsApproved(campaign("required"), hero, [item({ [key]: 4 })])).toBe(false);
    hero.data.form = { [key]: 4 };
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(false);
  });

  it("accepts the intact historical digest of a character approved after taking damage", () => {
    const hero = actor({
      level: 1, hp: { current: 6, max: 12 }, lifeState: "conscious", defeated: false, temporaryHp: 3,
      [DND_CHARACTER_REVIEW_DATA_KEY]: { id: "old", version: 1, status: "approved", validation: {},
        fingerprint: "sha256:f8537a89f4237e42a2483ef664d126e706a6b96d5ff59e07f101ba56f13dbfee" }
    });
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(true);
    hero.data.hp = { current: 6, max: 13 };
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(false);
  });

  it("honors an exact previous-format approval without silently changing its scope", () => {
    const casting = { preparedSpells: ["alarm"], spellbookSpells: ["alarm", "detect-magic"], preparedSpellCapacity: 4 };
    const hero = actor({ level: 1, spellcasting: casting, [DND_CHARACTER_REVIEW_DATA_KEY]: {
      id: "old", version: 1, status: "approved", validation: {},
      fingerprint: "sha256:82a64d289884bb0d0dcb4351073c45da3249aae6219768204559a3d9622b4c45"
    } });
    const before = structuredClone(hero);
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(true);
    expect(hero).toEqual(before);
    hero.data.spellcasting = { ...casting, preparedSpellCapacity: 5 };
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(false);
    hero.data.spellcasting = { ...casting, preparedSpells: ["detect-magic"] };
    expect(dndCharacterIsApproved(campaign("required"), hero, [])).toBe(false);
  });

  it("keeps packing, spending and recovery volatile without masking changed item definitions or maximums", () => {
    const hero = actor({ level: 1, attunedItemIds: ["ring"] });
    const initial = item({ quantity: 5, weightLb: 1, capacityLb: 10, charges: { current: 2, max: 3 } });
    const digest = (gear: Item) => dndCharacterReviewFingerprint(hero, [gear]);
    const baseline = digest(initial);
    const afterUse = dnd5eInventoryApplyPatch(initial, { adjustUses: -1 });
    expect(afterUse.data.charges).toEqual({ current: 1, max: 3 });
    expect(digest(afterUse)).toBe(baseline);
    hero.data.attunedItemIds = [];
    const packed = dnd5eInventoryApplyPatch(afterUse, { parentItemId: "pack", ammunitionSourceItemId: "stack" });
    expect(digest(packed)).toBe(baseline);
    const inventory = packed.data.dnd5eInventory as Record<string, unknown>;
    inventory.ammunitionSpent = 3;
    expect(digest(packed)).toBe(baseline);
    expect(digest(dnd5eInventoryApplyPatch(packed, { ammunitionRecovery: "recover" }))).toBe(baseline);
    expect(digest(dnd5eInventoryApplyPatch(packed, { containerCapacityLb: 12 }))).not.toBe(baseline);
    expect(digest(dnd5eInventoryApplyPatch(packed, { weightLb: 2 }))).not.toBe(baseline);
    for (const change of [{ weightLb: 2 }, { nested: { ammunitionSpent: 3 } }, { container: { capacityLb: 11 } }]) {
      expect(digest(item({ ...packed.data, dnd5eInventory: { ...inventory, ...change } }))).not.toBe(baseline);
    }
    expect(digest(item({ ...packed.data, charges: { current: 1, max: 4 } }))).not.toBe(baseline);

    const kit = item({ uses: 10 });
    const after = dnd5eInventoryApplyPatch(kit, { adjustUses: -1 });
    expect(digest(after)).toBe(digest(kit));
    expect(digest(item({ ...after.data, dnd5eInventory: { useLimit: 11 } }))).not.toBe(digest(kit));
  });

  it("recognizes the prior nested-inventory fingerprint after a shot, never after a definition change", () => {
    const hero = actor({ level: 1, [DND_CHARACTER_REVIEW_DATA_KEY]: {
      version: 1, id: "old", status: "approved", validation: {},
      fingerprint: "sha256:f9414cc2394bfd65a5c1cf27d6c30b482f520be9aad772745c99a3659bb5248c",
    } });
    const gear = item({ weightLb: 1, dnd5eInventory: { version: 1, weightLb: 1, quantity: 2, ammunitionSpent: 1 } });
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(true);
    gear.data.damageFormula = "1d8";
    expect(dndCharacterIsApproved(campaign("required"), hero, [gear])).toBe(false);
  });

  it("replays strict guided choices, catches forged options, and ignores absent legacy provenance", () => {
    const template = dnd5eSrdCharacterTemplate("fighter")!;
    const build = dnd5eSrdApplyCharacterOrigins(template, validFighterOptions);
    const legacy = actor(build.data);
    expect(dndCharacterReviewValidation(legacy, []).issues.filter((issue) => issue.code.startsWith("creation."))).toEqual([]);

    const validGuided = actor({
      ...build.data,
      dnd5eCharacterCreation: { version: 1, mode: "level-one-srd", templateId: "fighter", options: validFighterOptions },
    });
    expect(dndCharacterReviewValidation(validGuided, []).issues.filter((issue) => issue.code.startsWith("creation."))).toEqual([]);

    const forgedGuided = structuredClone(validGuided);
    (forgedGuided.data.dnd5eCharacterCreation as { options: Dnd5eSrdCharacterOriginOptions }).options.fightingStyle = "dueling";
    expect(dndCharacterReviewValidation(forgedGuided, []).issues).toContainEqual(expect.objectContaining({
      path: "/data/dnd5eCharacterCreation/options/fightingStyle",
      severity: "error",
      code: "creation.invalid_choice",
    }));
  });

  it("recognizes only a current matching approval under a required policy", () => {
    const reviewedActor = actor({ level: 1, hp: { current: 10, max: 10 } });
    const fingerprint = dndCharacterReviewFingerprint(reviewedActor, []);
    const review: DndCharacterReviewState = {
      version: 1,
      id: "crv_review",
      status: "approved",
      fingerprint,
      submittedAt: now,
      submittedByUserId: "usr_player",
      validation: {
        systemId: "dnd-5e-srd",
        rulesVersion: "test",
        actorSchemaVersion: "test",
        itemSchemaVersion: "test",
        errors: 0,
        warnings: 0,
        issues: [],
      },
      decision: { status: "approved", decidedAt: now, decidedByUserId: "usr_gm", overrideValidation: false },
    };
    reviewedActor.data[DND_CHARACTER_REVIEW_DATA_KEY] = review;
    expect(dndCharacterIsApproved(campaign("required"), reviewedActor, [])).toBe(true);
    reviewedActor.data.level = 2;
    expect(dndCharacterIsApproved(campaign("required"), reviewedActor, [])).toBe(false);
  });
});
