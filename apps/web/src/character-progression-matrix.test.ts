import { reviewAdvancementSkills } from "@open-tabletop/api-contracts/character-progression";
import type { Actor, Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import {
  buildDndCustomContent, dnd5eSrdAdvancementAlwaysPrepared, dnd5eSrdCompendiumEntry, dnd5eSrdAdvancementCantrips, dnd5eSrdAdvancementFeatGrant, dnd5eSrdAdvancementSpells,
  dnd5eSrdAdvancementSkillPool, dnd5eSrdAdvancementWizardBook, dnd5eSrdApplyCharacterOrigins, dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates,
  dnd5eSrdClassAdvancementProfile, dnd5eSrdClassLevel, dnd5eSrdMulticlassTraining, dnd5eSrdPreparedSpellIdsForClass,
  dnd5eSrdSpellReplacementLimit, dnd5eSrdSpellcastingClassProfile, dnd5eSrdStoredWeaponMasteryIds,
  dnd5eSrdSubclassOptionsForActor, dnd5eSrdValidateLevelOneCharacterCreation, dnd5eSrdWeaponMasteryChoiceCount,
  dnd5eSrdWeaponMasteryEligibleWeaponIds, planDndHomebrew, previewDnd5eSrdRules,
} from "../../../packages/system-sdk/src/index.js";
import { advancementSpellChoicePayload, advancementSpellSelectionStatus } from "./advancement-spell-choices.js";
import { suggestCharacter } from "./character-recommendations.js";
import { prepareCustomContent } from "./dnd-custom-content-draft.js";
import { homebrewExample } from "./dnd-homebrew-examples.js";

const templates = dnd5eSrdCharacterTemplates();
const origins = dnd5eSrdCharacterOrigins();
const hero = {
  id: "hero", name: "Reed", ownerUserId: "owner", type: "character", systemId: "dnd-5e-srd",
  campaignId: "table", permissions: {}, data: {}, createdAt: "2026-07-18", updatedAt: "2026-07-19",
} satisfies Actor;

// Keep existing preparations and fill open slots in catalog order. Check the web form
// accepts the choices before submitting its actual payload to the SDK.
function spellChoices(actor: Actor, className: string, level: number, items: Item[], restore: boolean) {
  const profile = dnd5eSrdSpellcastingClassProfile(className, level);
  if (!profile) return {};
  const free = [...dnd5eSrdAdvancementAlwaysPrepared(actor, items, profile.spellcastingAbility, profile.alwaysPreparedSpellIds)];
  const eligibleSpells = dnd5eSrdAdvancementSpells(className, profile.maxSpellLevel);
  const current = dnd5eSrdPreparedSpellIdsForClass(actor, className);
  const cantrips = dnd5eSrdAdvancementCantrips(actor, className, level, free);
  const limit = level > 1 ? dnd5eSrdSpellReplacementLimit(className) : undefined;
  const wizardBook = profile.spellbookAdditions ? dnd5eSrdAdvancementWizardBook(actor, items, free) : undefined;
  const path = {
    ...profile, nextClassLevel: level, eligibleSpells, wizardBook, cantrips, currentPreparedSpellIds: current,
    replacementLimit: typeof limit === "number" ? limit : undefined,
  };
  const book = wizardBook?.spellIds ?? [];
  const available = eligibleSpells.filter(({ id }) => !book.includes(id) && !free.includes(id)).map(({ id }) => id);
  const restored = restore ? available.splice(0, 6) : [];
  const additions = available.slice(0, profile.spellbookAdditions);
  const options = profile.spellbookAdditions ? [...book, ...restored, ...additions] : available;
  const prepared = [...new Set([...current, ...options])].filter((id) => !free.includes(id)).slice(0, profile.preparedSpellCapacity);
  const learned = cantrips?.options.slice(0, cantrips.additions).map(({ id }) => id) ?? [];
  expect(learned).toHaveLength(cantrips?.additions ?? 0);
  const status = advancementSpellSelectionStatus(path, prepared, additions, book, free, learned, restored);
  expect(status.complete, className + " " + level + " " + status.error).toBe(true);
  return { ...advancementSpellChoicePayload(path, prepared, additions, learned, restored), serverAlwaysPreparedSpellIds: free };
}

function advance(actor: Actor, className: string, level: number, items: Item[], restore = false): Actor {
  const profile = dnd5eSrdClassAdvancementProfile(actor, className)!;
  const training = dnd5eSrdMulticlassTraining(actor, className);
  const masteries = dnd5eSrdWeaponMasteryChoiceCount(className, level);
  const grant = dnd5eSrdAdvancementFeatGrant(className, level, actor);
  const [lowest] = Object.entries(actor.data.attributes as Record<string, number>).sort((a, b) => a[1] - b[1])[0]!;
  const subclassId = level === profile.subclassSelectionLevel ? dnd5eSrdSubclassOptionsForActor(actor, className)[0]?.id : undefined;
  const multiclassSkillId = training?.skillChoices[0];
  const { grant: skill } = reviewAdvancementSkills(dnd5eSrdAdvancementSkillPool(actor), className, level, subclassId, { multiclassSkillId });
  const selected = skill && skill.options.length >= skill.count ? skill.options.slice(0, skill.count) : undefined;
  const preview = previewDnd5eSrdRules({
    actor, operation: "advancement", className, hitPointMode: "fixed", subclassId,
    multiclassSkillId, multiclassToolId: training?.toolChoices[0],
    ...(skill && selected && { [skill.field]: selected }),
    weaponMasteryChoices: masteries > 0 && dnd5eSrdStoredWeaponMasteryIds(actor, className).length !== masteries
      ? dnd5eSrdWeaponMasteryEligibleWeaponIds(className).slice(0, masteries) : undefined,
    ...(grant && {
      featId: grant === "epic-boon" ? "boon-of-fortitude" : "ability-score-improvement",
      abilityChoices: { [lowest]: grant === "epic-boon" ? 1 : 2 },
    }),
    ...spellChoices(actor, className, level, items, restore),
  }, { spellItems: items });
  const step = className + " " + level;
  expect(preview.status, step + " " + JSON.stringify(preview.blockers)).toBe("ready");
  const advanced = { ...actor, data: preview.proposedData! };
  expect(dnd5eSrdClassLevel(advanced, className), step).toBe(level);
  expect(advanced.data.level, step).toBe(Number(actor.data.level) + 1);
  if (skill && selected) {
    const learned = skill.field === "skillExpertiseChoices" ? advanced.data.skillExpertise : advanced.data.skillProficiencies;
    expect(learned, step).toEqual(expect.arrayContaining(selected));
  }
  return advanced;
}

describe("guided builds and reviewed advancement", () => {
  it.each(templates)("advances $id to 20 and reviews the first three levels of each other class", (template) => {
    const input = suggestCharacter(template.id, origins, hero)!;
    expect(dnd5eSrdValidateLevelOneCharacterCreation(template, input).issues).toEqual([]);
    const { data, items: grants } = dnd5eSrdApplyCharacterOrigins(template, input);
    const items: Item[] = grants.flatMap(({ entryId, data }, index) => {
      const entry = dnd5eSrdCompendiumEntry(entryId);
      if (entry?.type !== "spell") return [];
      return [{
        id: "grant-" + index, actorId: hero.id, campaignId: hero.campaignId, systemId: hero.systemId,
        type: "spell", name: entry.name, data: { ...entry.data, compendiumId: entryId, ...data },
        createdAt: hero.createdAt, updatedAt: hero.updatedAt,
      }];
    });
    const primary = String(data.class);
    expect(primary).toBe(template.data.class);
    expect(data.level).toBe(1);
    let single: Actor = { ...hero, data };
    for (let level = 2; level <= 20; level++) single = advance(single, primary, level, items);

    // Qualify independently for all 11 alternatives. Keep the level-one training and spells.
    const attributes = { strength: 14, dexterity: 14, constitution: 14, intelligence: 14, wisdom: 14, charisma: 14 };
    for (const other of templates) {
      if (other.id === template.id) continue;
      let pair: Actor = { ...hero, data: { ...data, attributes } };
      for (let level = 1; level <= 3; level++) {
        pair = advance(pair, String(other.data.class), level, items);
        expect(dnd5eSrdClassLevel(pair, primary)).toBe(1);
      }
    }
  });

  it("advances all 12 workshop starters with a custom species and explicitly repairs only the missing Wizard book", () => {
    expect(templates).toHaveLength(12);
    expect(new Set(templates.map(({ data }) => data.class)).size).toBe(12);
    const { payload } = prepareCustomContent(homebrewExample("species")!);
    const species = buildDndCustomContent({ id: "campaign-item:species", ...payload });
    if (!species.ok) throw new Error(JSON.stringify(species.errors));
    for (const { id } of templates) {
      const skills = origins.classSkillChoices.find(({ templateId }) => templateId === id)!;
      const { data } = planDndHomebrew(hero, [], { target: {
        mode: "create", name: hero.name, templateId: id, classSkills: skills.skillIds.slice(0, skills.count),
        standardArrayAssignment: { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 10, charisma: 12 },
      }, size: "medium" }, [species.entry]);
      const actor = { ...hero, data };
      if (id === "wizard") {
        expect(dnd5eSrdAdvancementWizardBook(actor)).toEqual({ spellIds: [], recovery: { count: 6, maxSpellLevel: 1 } });
      }
      const next = advance(actor, String(data.class), 2, [], id === "wizard");
      if (id === "wizard") {
        expect(dnd5eSrdAdvancementWizardBook(next)?.spellIds).toHaveLength(8);
        expect(dnd5eSrdPreparedSpellIdsForClass(next, "Wizard")).toHaveLength(5);
      }
    }
  });
});
