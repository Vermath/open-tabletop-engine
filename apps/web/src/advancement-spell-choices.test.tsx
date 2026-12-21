import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AdvancementSpellChoices,
  advancementSpellChoicePayload,
  advancementSpellPathFor,
  advancementSpellSelectionStatus,
  type AdvancementSpellAcquisitionMode,
  type AdvancementSpellPathInfo
} from "./advancement-spell-choices.js";

const profiles: Array<{ className: string; ability: AdvancementSpellPathInfo["spellcastingAbility"]; mode: AdvancementSpellAcquisitionMode; capacity: number; additions: number }> = [
  { className: "Bard", ability: "charisma", mode: "prepared-class-level", capacity: 5, additions: 0 },
  { className: "Cleric", ability: "wisdom", mode: "prepared-long-rest", capacity: 5, additions: 0 },
  { className: "Druid", ability: "wisdom", mode: "prepared-long-rest", capacity: 5, additions: 0 },
  { className: "Paladin", ability: "charisma", mode: "prepared-long-rest", capacity: 3, additions: 0 },
  { className: "Ranger", ability: "wisdom", mode: "prepared-long-rest", capacity: 3, additions: 0 },
  { className: "Sorcerer", ability: "charisma", mode: "prepared-class-level", capacity: 4, additions: 0 },
  { className: "Warlock", ability: "charisma", mode: "prepared-class-level", capacity: 3, additions: 0 },
  { className: "Wizard", ability: "intelligence", mode: "spellbook", capacity: 5, additions: 2 }
];

function pathFor(profile: typeof profiles[number]): AdvancementSpellPathInfo {
  return {
    className: profile.className,
    nextClassLevel: 2,
    spellcastingAbility: profile.ability,
    acquisitionMode: profile.mode,
    maxSpellLevel: 1,
    preparedSpellCapacity: profile.capacity,
    spellbookAdditions: profile.additions,
    eligibleSpells: Array.from({ length: 9 }, (_, index) => ({
      id: `${profile.className.toLowerCase()}-spell-${index + 1}`,
      name: `${profile.className} Spell ${index + 1}`,
      level: 1,
      school: index % 2 === 0 ? "evocation" : "abjuration",
      ritual: index === 0,
      classes: [profile.className],
      source: "SRD 5.2.1"
    }))
  };
}

describe("all-class spell advancement choices", () => {
  it.each(profiles)("requires and renders the exact $className level-two profile", (profile) => {
    const path = pathFor(profile);
    const existingBook = profile.className === "Wizard" ? path.eligibleSpells.slice(0, 5).map((spell) => spell.id) : [];
    const additions = profile.className === "Wizard" ? path.eligibleSpells.slice(5, 7).map((spell) => spell.id) : [];
    const prepared = profile.className === "Wizard" ? existingBook : path.eligibleSpells.slice(0, profile.capacity).map((spell) => spell.id);
    expect(advancementSpellSelectionStatus(path, prepared, additions, existingBook)).toEqual(expect.objectContaining({
      complete: true,
      preparedCount: profile.capacity,
      preparedRequired: profile.capacity,
      spellbookAdditionCount: profile.additions,
      spellbookAdditionsRequired: profile.additions
    }));
    const html = renderToStaticMarkup(createElement(AdvancementSpellChoices, {
      path,
      preparedSpellIds: prepared,
      wizardSpellbookAdditions: additions,
      existingSpellbookIds: existingBook,
      canChoose: true,
      onPreparedSpellIdsChange: () => undefined,
      onWizardSpellbookChange: () => undefined
    }));
    expect(html).toContain(`${profile.className} level 2 spells`);
    expect(html).toContain(`Choose exactly ${profile.capacity} normal prepared spell`);
    expect(html).toContain(`${profile.className} spell choices are complete.`);
    expect(html).toContain(`${profile.ability[0]!.toUpperCase()}${profile.ability.slice(1)}`);
  });

  it("lets a saved Wizard draft release hidden choices when another editor has already restored the missing spells", () => {
    const path = pathFor(profiles.find((entry) => entry.className === "Wizard")!);
    const ids = path.eligibleSpells.map(({ id }) => id);
    path.wizardBook = { spellIds: ids.slice(0, 6) };
    const render = (restored: string[], additions: string[]) => renderToStaticMarkup(createElement(AdvancementSpellChoices, {
      path, preparedSpellIds: ids.slice(0, 5), wizardSpellbookAdditions: additions, wizardSpellbookRecovery: restored,
      canChoose: true, onPreparedSpellIdsChange: () => undefined, onWizardSpellbookChange: () => undefined,
    }));
    expect(render(ids.slice(1, 6), ids.slice(6, 8))).toContain("Remove outdated spell choices");
    expect(render([], ids.slice(5, 7))).toContain("Remove outdated spell choices");
    expect(render([], ids.slice(6, 8))).not.toContain("Remove outdated spell choices");
  });

  it("keeps earlier Wizard choices distinct from additions and requires a legal repair before preparation", () => {
    const path = pathFor(profiles.find((entry) => entry.className === "Wizard")!);
    const ids = path.eligibleSpells.map((spell) => spell.id);
    const existing = ids.slice(0, 1), restored = ids.slice(1, 6), additions = ids.slice(6, 8);
    path.wizardBook = { spellIds: existing, recovery: { count: 5, maxSpellLevel: 1 } };
    path.eligibleSpells[8]!.level = 2;
    const prepared = [existing[0]!, ...restored.slice(1, 3), ...additions];
    const status = (values: string[]) => advancementSpellSelectionStatus(path, prepared, additions, [], [], [], values);
    expect(status([]).error).toContain("Restore 5");
    expect(status(restored).complete).toBe(true);
    for (const invalid of [existing[0]!, restored[1]!, additions[0]!, ids[8]!, "unknown"]) {
      expect(status([invalid, ...restored.slice(1)]).complete).toBe(false);
    }
    expect(advancementSpellChoicePayload(path, prepared, additions, [], restored)).toEqual({
      classPreparedSpellChoices: prepared, wizardSpellbookAdditions: additions, wizardSpellbookRecovery: restored,
    });
    const markup = renderToStaticMarkup(createElement(AdvancementSpellChoices, {
      path, preparedSpellIds: prepared, wizardSpellbookAdditions: additions, wizardSpellbookRecovery: restored, canChoose: true,
      onPreparedSpellIdsChange: () => undefined, onWizardSpellbookChange: () => undefined,
    }));
    const picker = markup.split('aria-label="Wizard spellbook recovery"')[1]!.split("</fieldset>")[0]!;
    expect(picker).toContain("Restore 5 missing spells");
    expect(picker).toContain("Wizard Spell 2");
    expect(picker).not.toMatch(/Wizard Spell [1789]/);
    expect(markup).toContain("Choose exactly 2 new spellbook spells");
    path.wizardBook.issue = "Unknown entry. Review with your GM.";
    expect(status(restored).error).toBe(path.wizardBook.issue);
  });

  it("requires exactly two new Wizard additions and prepares only from the resulting book", () => {
    const path = pathFor(profiles.at(-1)!);
    const existingBook = path.eligibleSpells.slice(0, 5).map((spell) => spell.id);
    const additions = path.eligibleSpells.slice(5, 7).map((spell) => spell.id);
    expect(advancementSpellSelectionStatus(path, existingBook, additions.slice(0, 1), existingBook).error).toContain("exactly 2");
    expect(advancementSpellSelectionStatus(path, [...existingBook.slice(0, 4), path.eligibleSpells[8]!.id], additions, existingBook).error).toContain("resulting spellbook");
    expect(advancementSpellSelectionStatus(path, existingBook, [existingBook[0]!, additions[0]!], existingBook).error).toContain("not already");
    expect(advancementSpellChoicePayload(path, existingBook, additions)).toEqual({
      classPreparedSpellChoices: existingBook,
      wizardSpellbookAdditions: additions
    });
  });

  it("selects the exact class-and-level path when switching to an eligible multiclass", () => {
    const bard = pathFor(profiles[0]!);
    const wizard = pathFor(profiles.at(-1)!);
    expect(advancementSpellPathFor([bard, wizard], "wizard", 2)).toBe(wizard);
    expect(advancementSpellPathFor([bard, wizard], "Wizard", 3)).toBeUndefined();
    expect(advancementSpellChoicePayload(undefined, ["ignored"], ["ignored"])).toEqual({});
  });

  it("keeps optional new cantrips separate from prepared choices and submits only complete, unique sets", () => {
    const path = pathFor(profiles[0]!);
    const prepared = path.eligibleSpells.slice(0, path.preparedSpellCapacity).map(({ id }) => id);
    path.cantrips = { additions: 2, options: [{ id: "spark", name: "Spark" }, { id: "light", name: "Light" }] };
    const status = (cantrips: string[]) => advancementSpellSelectionStatus(path, prepared, [], [], [], cantrips);
    expect(status([]).complete).toBe(true);
    expect(status(["spark"]).error).toContain("exactly 2");
    expect(status(["spark", "spark"]).complete).toBe(false);
    expect(status(["light", prepared[0]!]).complete).toBe(false);
    expect(status(["light", "spark"]).complete).toBe(true);
    expect(advancementSpellChoicePayload(path, prepared, [], ["light", "spark"])).toEqual({
      classPreparedSpellChoices: prepared, classCantripChoices: ["light", "spark"],
    });
    expect(advancementSpellChoicePayload(path, prepared, [])).not.toHaveProperty("classCantripChoices");
  });

  it("keeps earlier choices available, excludes newly free grants and counts replacements separately from new slots", () => {
    const path = pathFor(profiles[0]!);
    const ids = path.eligibleSpells.map(({ id }) => id);
    path.currentPreparedSpellIds = ids.slice(0, 4);
    path.replacementLimit = 1;
    expect(advancementSpellSelectionStatus(path, ids.slice(1, 6), []).complete).toBe(true);
    expect(advancementSpellSelectionStatus(path, ids.slice(2, 7), []).error).toContain("Keep at least 3");
    path.alwaysPreparedSpellIds = [ids[0]!];
    expect(advancementSpellSelectionStatus(path, ids.slice(0, 5), []).error).toContain("Always-prepared");
    expect(advancementSpellSelectionStatus(path, ids.slice(2, 7), []).complete).toBe(true);
    const render = (preparedSpellIds: string[]) => renderToStaticMarkup(createElement(AdvancementSpellChoices, {
      path, preparedSpellIds, wizardSpellbookAdditions: [], canChoose: true,
      onPreparedSpellIdsChange: () => undefined, onWizardSpellbookChange: () => undefined
    }));
    expect(render([])).toContain('class="ghost-button small">Keep current preparations');
    expect(render(ids.slice(4, 9))).toContain('disabled="">Keep current preparations');
  });

  it("excludes always-prepared spells from the normal prepared count", () => {
    const path = pathFor(profiles[1]!);
    const prepared = path.eligibleSpells.slice(0, path.preparedSpellCapacity).map((spell) => spell.id);
    expect(advancementSpellSelectionStatus(path, prepared, [], [], [prepared[0]!]).error).toContain("Always-prepared");
  });
});
