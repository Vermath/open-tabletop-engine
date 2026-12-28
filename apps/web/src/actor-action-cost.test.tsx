import type { Actor, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdCompendiumEntry, dnd5eSrdSheet } from "../../../packages/system-sdk/src/index.js";
import { actionPreviewContinuationTickets, createActionPreviewFingerprint } from "./action-preview-state.js";
import { actorActionRequest, unspentRollRequiresPreparation } from "./actor-action-review.js";
import { ActorActionCost } from "./actor-action-cost.js";
import { actorActionResourcePlan, type ActorResourcePlan } from "./actor-action-resources.js";
import { actorActionDiceFormula, actorActionOptions } from "./actor-sheet-data.js";
import { actorCoreStatistics, actorSheetItems } from "./actor-sheet-model.js";
import { actionRollDisplay, ActionRollPreview, sourcedD20Description } from "./actor-roll-mode.js";
import { CoreStatisticsSection } from "./actor-panel.js";

const timestamp = "2026-07-17T10:00:00.000Z";
const record = { campaignId: "campaign", systemId: "dnd-5e-srd", createdAt: timestamp, updatedAt: timestamp };
const actor: Actor = {
  ...record, id: "owner", type: "character", name: "Sora", permissions: {},
  data: {
    class: "Cleric", level: 3, attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 12, wisdom: 16, charisma: 10 },
    spellSlots: { level1: { current: 0, max: 4 }, level2: { current: 2, max: 2 } },
    resources: { layOnHands: { current: 9, max: 15 }, gnomeSpeakWithAnimals: { current: 2, max: 2 } }
  }
};
function spell(id: string, data: Record<string, unknown> = {}): Item {
  const entry = dnd5eSrdCompendiumEntry(id)!;
  return { ...record, actorId: actor.id, type: "spell", name: entry.name, id, data: { ...entry.data, prepared: true, ...data } };
}
const healing = spell("healing-word");
const action = "spell-healing-word-healing";
it("strikes with a weapon that is already out for free, at the level that called it up", () => {
  const weapon = { ...healing, id: "blade", data: { compendiumId: "spiritual-weapon", level: 2, prepared: true, concentration: true } };
  const held = { ...actor, data: { ...actor.data, rulesEngine: { concentration: { rollId: "spell-blade-attack", castLevel: 4 } } } };
  expect(actorActionResourcePlan(held, [weapon], "spell-blade-attack", true, "2")).toEqual({
    input: { spellSlotLevel: 4 }, control: { kind: "fixed", label: "Level 4 · already out · no slot" },
  });
  expect(actorActionResourcePlan(actor, [weapon], "spell-blade-attack", true).control?.kind).toBe("cast");
});

it("offers no bigger slot for a book spell that is paid for with points", () => {
  const smite = { ...healing, id: "smite", data: { ...healing.data, customContentKind: "spell", level: 1, resourceCost: { resource: "layOnHands", amount: 3 } } };
  expect(actorActionResourcePlan(actor, [smite], "spell-smite-healing", true, "2")).toMatchObject({
    input: {}, control: { kind: "fixed", label: expect.stringMatching(/^Costs 3 .* · 9 left$/) },
  });
});

const cast = (value?: string, consume = true) => actorActionResourcePlan(actor, [healing], action, consume, value);
const render = (plan: ActorResourcePlan, consume = true) =>
  renderToStaticMarkup(<ActorActionCost plan={plan} consume={consume} disabled={false} onChange={vi.fn()} />);
const base = {
  campaignId: actor.campaignId, actorId: actor.id, actorUpdatedAt: actor.updatedAt, systemId: actor.systemId, rollId: action,
  targetActorId: "ally", applyEffect: true, consumeResources: true,
};

describe("actor sheet casting costs", () => {
  it("never upgrades an empty pool silently and retains explicit upcasting through preview and prepare", () => {
    expect(cast().input).toEqual({ spellSlotLevel: 1 });
    const second = cast("2");
    expect(second).toMatchObject({ input: { spellSlotLevel: 2 }, control: { kind: "cast", selected: { pool: { current: 2 } } } });
    expect(render(second)).toContain("Level 1 slot · 0/4 left");
    expect(render(second)).toContain("Level 2 slot · upcast · 2/2 left");
    expect(render(second)).toContain("2/2 now · 1 after use");
    expect(render(cast("2", false), false)).toContain("No points or slots will be spent");
    expect(cast("9").problem).toContain("changed");
    expect(cast("9").input).toEqual({});
    expect(actorActionRequest(action, timestamp, { ...base, ...second.input }, "gm_only")).toMatchObject({
      rollId: action, spellSlotLevel: 2, consumeResources: true, targetActorId: "ally", visibility: "gm_only"
    });
    const keys = [cast().input, second.input, { useFreeResource: true }, { resourceAmount: 1 }, { resourceAmount: 3 }]
      .map((input) => createActionPreviewFingerprint({ ...base, ...input }));
    expect(new Set(keys)).toHaveLength(5);
  });

  it("makes genuine SRD utility casts available from a server roll, retaining their free resource option", () => {
    const speak = spell("speak-with-animals", { speciesSpellResource: "gnomeSpeakWithAnimals", speciesSpellResourceLabel: "Gnome Speak with Animals" });
    const rolls = dnd5eSrdSheet(actor, [speak]).quickRolls;
    const id = "spell-speak-with-animals-effect";
    const options = actorActionOptions(actor, [speak], rolls);
    expect(options.filter((option) => option.rollId === id)).toEqual([
      expect.objectContaining({ label: "Speak with Animals Effect", description: "self · 10 minutes" })
    ]);
    const plan = actorActionResourcePlan(actor, [speak], id, true, "feature");
    expect(plan.input).toEqual({ useFreeResource: true });
    expect(render(plan)).toContain("Gnome Speak with Animals · no slot · 2/2 left");
    expect(actorActionRequest(id, timestamp, { consumeResources: true, ...plan.input }, "public")).toMatchObject({ useFreeResource: true });
    for (const ineligible of [
      { ...speak, actorId: "other" }, { ...speak, campaignId: "other" },
      { ...speak, data: { ...speak.data, prepared: false } }, { ...speak, data: { ...speak.data, minimumCharacterLevel: 5 } }
    ]) expect(actorActionOptions(actor, [ineligible], rolls).some((option) => option.rollId === id)).toBe(false);
    expect(actorActionOptions(actor, [speak], [{ id, label: "Forged", formula: "0", metadata: { sourceItemType: "spell", sourceItemId: "other" } }])
      .some((option) => option.rollId === id)).toBe(false);
    expect(actorActionResourcePlan(actor, [speak], action, true, "feature")).toEqual({ input: {} });
  });

  it("does not offer upcasting for cantrips, at-will spells, unprepared items or a fixed Pact Magic pool", () => {
    const mage = { ...actor, data: { ...actor.data, class: "Warlock", spellSlots: { level2: { current: 1, max: 2 } } } };
    const pact = actorActionResourcePlan(mage, [healing], action, true);
    expect(pact.input).toEqual({});
    expect(render(pact)).toContain("Pact Magic · Level 2 · 1/2 left");
    expect(render(pact)).not.toContain("upcast");
    expect(render(actorActionResourcePlan(actor, [spell("healing-word", { level: 0 })], action, true))).toContain("Cantrip · no slot");
    expect(render(actorActionResourcePlan(actor, [spell("healing-word", { atWill: true })], action, true))).toContain("Level 1 · no slot");
    expect(actorActionResourcePlan(actor, [spell("healing-word", { prepared: false })], action, true).control).toBeUndefined();
    expect(actorActionResourcePlan({ ...actor, systemId: "generic-fantasy" }, [healing], action, true).control).toBeUndefined();
  });

  it("offers the exact multiclass Pact Magic level on attack and damage rolls only when the sheet authorizes it", () => {
    const caster = { ...actor, data: { ...actor.data,
      classes: [{ className: "Wizard", level: 2 }, { className: "Warlock", level: 3 }],
      spellSlots: { level1: { current: 2, max: 3 } }, pactSlots: { level2: { current: 1, max: 2 } }
    } };
    const orb = spell("chromatic-orb");
    const rolls = dnd5eSrdSheet(caster, [orb]).quickRolls;
    for (const suffix of ["attack", "damage"]) {
      const id = "spell-chromatic-orb-" + suffix;
      const roll = rolls.find((candidate) => candidate.id === id);
      expect(roll?.metadata?.pactSlotLevel).toBe(2);
      const pact = actorActionResourcePlan(caster, [orb], id, true, "pact", undefined, roll);
      expect(render(pact)).toContain("Pact Magic · Level 2 · 1/2 left");
      expect(pact.input).toEqual({ usePactSlot: true });
      expect(actorActionRequest(id, timestamp, { consumeResources: true, ...pact.input }, "public")).toMatchObject({ usePactSlot: true });
      const stale = actorActionResourcePlan(caster, [orb], id, true, "pact");
      expect(stale.problem).toContain("changed");
      expect(stale.input).toEqual({});
    }
  });

  it("allows a spellbook ritual without preparing it and keeps a prepared spell's normal casting option", () => {
    const wizard = { ...actor, data: { ...actor.data, class: "Wizard", spellcasting: { spellbookSpells: ["alarm", "detect-magic"] } } };
    const book = { inSpellbook: true, spellSources: [{ kind: "class", className: "Wizard" }] };
    const alarm = spell("alarm", { ...book, prepared: false, compendiumId: "alarm" });
    const detect = spell("detect-magic", { ...book, compendiumId: "detect-magic" });
    const items = [alarm, detect];
    const rolls = dnd5eSrdSheet(wizard, items).quickRolls;
    const options = actorActionOptions(wizard, items, rolls);
    const id = "spell-alarm-effect";
    const preparedId = "spell-detect-magic-effect";
    expect(options.map((option) => option.rollId)).toContain(id);
    expect(actorActionOptions(wizard, items).map((option) => option.rollId)).not.toContain(id);
    const ritual = actorActionResourcePlan(wizard, items, id, true, undefined, undefined, rolls.find((roll) => roll.id === id));
    expect(ritual.input).toEqual({ ritualCast: true });
    expect(render(ritual)).toContain("Spellbook ritual · no slot");
    expect(render(ritual)).not.toContain("<select");
    const quick = rolls.find((roll) => roll.id === preparedId);
    expect(actorActionResourcePlan(wizard, items, preparedId, true, undefined, undefined, quick).input).toEqual({ spellSlotLevel: 1 });
    const selected = actorActionResourcePlan(wizard, items, preparedId, true, "ritual", undefined, quick);
    expect(selected.input).toEqual({ ritualCast: true });
    expect(actorActionRequest(id, timestamp, { consumeResources: true, ...selected.input }, "public")).toMatchObject({ ritualCast: true });
  });

  it("requires an active prepared ritual or the exact Wizard spellbook before offering no-slot casting", () => {
    const detect = spell("detect-magic", { compendiumId: "detect-magic" });
    const id = "spell-detect-magic-effect";
    const roll = dnd5eSrdSheet(actor, [detect]).quickRolls.find((action) => action.id === id)!;
    expect(roll.metadata).toMatchObject({ ritualCastable: true, ritualSource: "prepared" });
    const option = actorActionResourcePlan(actor, [detect], id, true, "ritual", undefined, roll);
    expect(option.input).toEqual({ ritualCast: true });
    expect(render(option)).toContain("Prepared ritual · no slot");
    const bookSpell = { ...detect, data: { ...detect.data, prepared: false, inSpellbook: true,
      spellSources: [{ kind: "class", className: "Wizard" }] } };
    const wizard = { ...actor, data: { ...actor.data, class: "Wizard", spellcasting: { spellbookSpells: ["detect-magic"] } } };
    const bookRoll = dnd5eSrdSheet(wizard, [bookSpell]).quickRolls.find((action) => action.id === id)!;
    expect(bookRoll.metadata).toMatchObject({ ritualCastable: true, ritualSource: "spellbook" });
    const removed = { ...wizard, data: { ...wizard.data, spellcasting: { spellbookSpells: [] } } };
    for (const [caster, stale] of [[actor, roll], [wizard, roll], [actor, bookRoll], [removed, bookRoll]] as const) {
      expect(actorActionOptions(caster, [bookSpell], [stale]).some((action) => action.rollId === id)).toBe(false);
      expect(actorActionResourcePlan(caster, [bookSpell], id, true, "ritual", undefined, stale)).toEqual({ input: {} });
    }
  });

  it("keeps a Wizard spell when its second, High Elf grant unlocks later", () => {
    const id = "detect-magic";
    const rollId = "spell-" + id + "-effect";
    const wizard = { ...actor, data: { ...actor.data, class: "Wizard", level: 1,
      spellcasting: { spellbookSpells: [id], preparedSpells: [id] } } };
    const detect = spell(id, {
      classSpell: true, speciesSpell: true, alwaysPrepared: true, inSpellbook: true, compendiumId: id,
      spellSources: [{ kind: "class", className: "Wizard", selectedAtLevel: 1 }, { kind: "species", speciesId: "elf" }],
      speciesSpellResource: "elfLineageLevel3", freeCastResource: "elfLineageLevel3", minimumCharacterLevel: 3
    });
    const sheet = dnd5eSrdSheet(wizard, [detect]);
    const view = actorSheetItems(wizard, [detect], sheet.spells);
    const quick = sheet.quickRolls.find((roll) => roll.id === rollId);
    expect(actorActionOptions(wizard, view, sheet.quickRolls).map((option) => option.rollId)).toContain(rollId);
    const plan = actorActionResourcePlan(wizard, view, rollId, true, undefined, undefined, quick);
    expect(plan.input).toEqual({ spellSlotLevel: 1 });
    expect(render(plan)).toContain("Spellbook ritual");
    expect(render(plan)).not.toContain('value="feature"');
    const later = { ...wizard, data: { ...wizard.data, level: 3 } };
    const laterSheet = dnd5eSrdSheet(later, [detect]);
    const laterView = actorSheetItems(later, [detect], laterSheet.spells);
    expect(render(actorActionResourcePlan(later, laterView, rollId, true, undefined, undefined, quick))).toContain('value="feature"');
    expect(detect.data).toMatchObject({ alwaysPrepared: true, minimumCharacterLevel: 3, speciesSpellResource: "elfLineageLevel3" });
    const newer = { ...detect, updatedAt: "2026-07-17T11:00:00.000Z" };
    expect(actorSheetItems(wizard, [newer], sheet.spells)[0]).toBe(newer);
    const unprepared = { ...wizard, data: { ...wizard.data, spellcasting: { spellbookSpells: [id], preparedSpells: [] } } };
    const book = dnd5eSrdSheet(unprepared, [detect]);
    expect(actorActionResourcePlan(unprepared, book.spells, rollId, true, undefined, undefined, quick).input).toEqual({ ritualCast: true });
    const onlyElf = { ...detect, data: { ...detect.data, classSpell: false, spellSources: [{ kind: "species" }] } };
    expect(dnd5eSrdSheet(wizard, [onlyElf]).quickRolls.some((roll) => roll.id === rollId)).toBe(false);
  });

  it("uses a verified Magic Initiate entry on an older sheet before the lineage unlocks", () => {
    const entry = "ray-of-sickness";
    const name = "backgroundMagicInitiate";
    const fighter = { ...actor, data: { class: "Fighter", level: 1, origin: {
      [name]: { spell: entry, ability: "intelligence", freeCastResource: name }
    }, resources: { [name]: { current: 1, max: 1 } } } };
    const old = spell(entry, { compendiumId: entry, originFeatSpell: true, speciesSpell: true, minimumCharacterLevel: 3,
      alwaysPrepared: true, spellcastingAbility: "intelligence", freeCastResource: name, freeCastResourceLabel: "Magic Initiate",
      speciesSpellResource: "tieflingLegacyLevel3" });
    const sheet = dnd5eSrdSheet(fighter, [old]);
    const view = actorSheetItems(fighter, [old], sheet.spells);
    const rollId = "spell-ray-of-sickness-attack";
    expect(actorActionOptions(fighter, view, sheet.quickRolls).map((action) => action.rollId)).toContain(rollId);
    expect(view[0]!.data.speciesSpellResource).toBeUndefined();
    const plan = actorActionResourcePlan(fighter, view, rollId, true, "feature");
    expect(plan.input).toEqual({ useFreeResource: true });
    expect(render(plan)).toContain("Magic Initiate · no slot · 1/1 left");
    expect(old.data.minimumCharacterLevel).toBe(3);
  });

  it("uses only the chosen follow-up allowance, binding the committed level even if that slot is now empty", () => {
    const orb = spell("chromatic-orb");
    const damageId = "spell-chromatic-orb-damage";
    const combat = { id: "combat-1", round: 1, turnIndex: 0 };
    const ledger = { ...combat, actorId: actor.id, tickets: [
      { continuationId: "first", targetActorIds: ["t"], allowances: [{ rollId: "other", spellSlotLevel: 8 }, { rollId: damageId, spellSlotLevel: 2 }] },
      { continuationId: "second", targetActorIds: ["t"], allowances: [{ rollId: damageId, spellSlotLevel: 1 }] }
    ] };
    const data = { rulesEngine: { actionEconomy: { continuations: { [combat.id]: ledger } } } };
    const tickets = actionPreviewContinuationTickets(data, actor.id, combat, damageId, ["t"]);
    expect(tickets.map((ticket) => ticket.spellSlotLevel)).toEqual([2, 1]);
    const follow = actorActionResourcePlan(actor, [orb], damageId, true, "2", tickets[1]);
    expect(follow.input).toEqual({ spellSlotLevel: 1 });
    expect(render(follow)).toContain("Level 1 follow-up · no second slot");
    expect(render(follow)).not.toContain("<select");
    expect(actionPreviewContinuationTickets(data, actor.id, combat, damageId, ["other"])).toEqual([]);
  });

  it("bounds variable healing without silently clamping input", () => {
    const points = (value?: string) => actorActionResourcePlan(actor, [], "feature-lay-on-hands-healing", true, value);
    expect(points().input).toEqual({ resourceAmount: 5 });
    expect(points("7").input).toEqual({ resourceAmount: 7 });
    expect(render(points("7"))).toContain("9/15 now · 2 after use");
    expect(actorActionRequest("feature-lay-on-hands-healing", timestamp, { consumeResources: true, ...points("7").input }, "public"))
      .toMatchObject({ resourceAmount: 7 });
    for (const invalid of ["", "-1", "0", "2.4", "10", "1e2"]) {
      expect(points(invalid).input).toEqual({});
      expect(points(invalid).problem).toContain("1 to 9");
    }
    expect(actorActionResourcePlan(actor, [], "feature-hunters-mark-damage", true, "feature")).toEqual({ input: {} });
    for (const id of ["feature-divine-smite-damage", "feature-hunters-mark-cast", "feature-wild-companion"]) {
      expect(actorActionResourcePlan(actor, [], id, true, "feature").input).toEqual({ useFreeResource: true });
    }
  });

  it("keeps combat and controlled creature actions prepared when resource spending is off", () => {
    const preview = { resolution: { commitMode: "preview" as const, action: { kind: "action" as const, label: "Cast" } } };
    expect(unspentRollRequiresPreparation(preview, false)).toBe(false);
    expect(unspentRollRequiresPreparation(preview, true)).toBe(true);
    expect(unspentRollRequiresPreparation({ ...preview, controlledCreatureHandoff: {} }, false)).toBe(true);
    const action = { kind: "free" as const, label: "Damage", metadata: { continuationId: "commit-1" } };
    expect(unspentRollRequiresPreparation({ resolution: { ...preview.resolution, action } }, true)).toBe(true);
    expect(unspentRollRequiresPreparation({}, false)).toBe(true);
  });
});

describe("server-derived roll modes", () => {
  it("distinguishes class copies in Actions without leaking formula placeholders or changing roll IDs", () => {
    const multi = { ...actor, data: { ...actor.data, classes: [{ className: "Cleric", level: 2 }, { className: "Bard", level: 1 }] } };
    const cleric = spell("healing-word", { preparedForClass: "Cleric", spellcastingAbility: "wisdom" });
    const bard = { ...spell("healing-word", { preparedForClass: "Bard", spellcastingAbility: "charisma" }), id: "healing-word-bard" };
    const items = [cleric, bard];
    const rolls = dnd5eSrdSheet(multi, items).quickRolls;
    const actions = actorActionOptions(multi, items, rolls).filter((option) => option.rollId.startsWith("spell-"));
    expect(actions.map(({ rollId, label }) => [rollId, label])).toEqual([
      [action, "Healing Word Healing · Cleric"], ["spell-healing-word-bard-healing", "Healing Word Healing · Bard"]
    ]);
    expect(actions.map(actorActionDiceFormula)).toEqual(["2d4+3", "2d4+0"]);
    const current = actionRollDisplay(actions[1]!, rolls.find((roll) => roll.id === actions[1]!.rollId),
      { rollId: actions[1]!.rollId, formula: "2d4+0+2d4" });
    expect(current.description).toBe("Healing Word Healing: 2d4+0+2d4");
    const single = actorActionOptions(multi, [cleric, { ...bard, data: { ...bard.data, prepared: false } }], rolls);
    expect(single.find((row) => row.rollId === action)?.label).toBe("Healing Word Healing");
  });

  it("keeps class-specific utility labels and the Magic Initiate ability through sheet review", () => {
    const charm = spell("charm-person", { preparedForClass: "Wizard", spellcastingAbility: "intelligence" });
    const bard = { ...spell("charm-person", { preparedForClass: "Bard", spellcastingAbility: "charisma" }), id: "charm-bard" };
    const gift = spell("healing-word", { originFeat: "Magic Initiate (Cleric)", spellcastingAbility: "intelligence" });
    const items = [charm, bard, gift];
    const rolls = dnd5eSrdSheet(actor, items).quickRolls;
    const actions = actorActionOptions(actor, items, rolls);
    expect(actions.filter((row) => row.rollId.endsWith("-effect")).map((row) => row.label))
      .toEqual(expect.arrayContaining(["Charm Person Effect · Wizard", "Charm Person Effect · Bard"]));
    const local = actions.find((row) => row.rollId === action)!;
    expect(local.description).toBe("Healing Word Healing: 2d4+1");
    expect(actionRollDisplay(local, rolls.find((roll) => roll.id === action)).description).toBe(local.description);
  });

  it("labels a caster's sheet formula when the target preview is private", () => {
    const option = { rollId: "spell-word-healing", description: "Healing Word Healing: 2d4+4", label: "Healing Word Healing" };
    const sheet = { id: option.rollId, label: option.label, formula: "2d4+4+3" };
    const hidden = { rollId: option.rollId, formula: "" };
    expect(actionRollDisplay(option, sheet, hidden).description).toBe("Healing Word Healing: 2d4+4+3");
    const render = (formula: string, id = sheet.id) =>
      renderToStaticMarkup(<ActionRollPreview roll={{ ...hidden, formula }} sheet={{ ...sheet, id }} />);
    expect(render("")).toContain("Sheet formula</span><strong>2d4+4+3");
    expect(render("")).toContain("Target-specific roll hidden");
    expect(render("", "other")).not.toMatch(/Sheet formula|2d4|Roll preview/);
    expect(render("0")).toContain("Roll preview</span><strong>No dice");
    expect(render("4d4+4+4")).not.toMatch(/Sheet formula|2d4|hidden/);
  });

  it("keeps the true formula and source on actions, including target-specific cancellation", () => {
    const strike = { rollId: "item-lance-attack", description: "Lance Attack: 1d20+4", label: "Lance Attack" };
    const quick = { id: strike.rollId, label: strike.label, formula: "2d20kl1+4", metadata: { d20Mode: "disadvantage", disadvantageSources: ["Poisoned"] } };
    const display = actionRollDisplay(strike, quick);
    expect(display.description).toContain("2d20kl1+4 · Disadvantage from Poisoned");
    expect(actorActionDiceFormula(display)).toBe("2d20kl1+4");
    const target = actionRollDisplay(strike, quick, {
      rollId: strike.rollId, formula: "1d20+4", d20Mode: "normal", advantageSources: ["Prone"], disadvantageSources: ["Poisoned"]
    });
    expect(target.description).toContain("1d20+4 · Advantage from Prone and Disadvantage from Poisoned cancel");
    expect(actionRollDisplay(strike, { ...quick, id: "another" })).toBe(strike);
  });

  it("shortens a simple check and gives a blessed save room for all its dice", () => {
    const quickRolls = [
      { id: "ability-strength", label: "Strength Check", formula: "1d20+2" },
      { id: "save-strength", label: "Strength Save", formula: "1d20+4+1d4" }
    ];
    const html = renderToStaticMarkup(<CoreStatisticsSection stats={actorCoreStatistics({ quickRolls })} canRoll onRoll={vi.fn()} />);
    expect(html).toContain('aria-label="Roll Strength check 1d20+2"');
    expect(html).toContain("Check<strong>+2</strong>");
    expect(html).toContain('aria-label="Roll Strength saving throw 1d20+4+1d4"');
    expect(html).toContain("Save<strong>1d20+4+1d4</strong>");
    expect(html.match(/data-full-formula="true"/g)).toHaveLength(1);
  });

  it("shows sources on initiative, checks, skills and automatic saving throws without mistaking numeric zero for failure", () => {
    const penalty = { d20Mode: "disadvantage", disadvantageSources: ["Poisoned"], conditionPenalty: -2 };
    const quickRolls = [
      { id: "initiative", label: "Initiative", formula: "2d20kl1", metadata: penalty },
      { id: "ability-dexterity", label: "Dexterity Check", formula: "2d20kl1", metadata: penalty },
      { id: "skill-stealth", label: "Stealth Check", formula: "2d20kl1+2", metadata: penalty },
      { id: "save-dexterity", label: "Dexterity Save", formula: "0", metadata: { automaticFailure: true, conditionSources: ["paralyzed"] } }
    ];
    const html = renderToStaticMarkup(<CoreStatisticsSection stats={actorCoreStatistics({ quickRolls })} canRoll onRoll={vi.fn()} />);
    expect(html).toContain("Save · Auto-fail");
    expect(html).toContain("Post Dexterity saving throw · Automatic failure · paralyzed");
    expect(html).toContain("Roll Stealth check 2d20kl1+2; Disadvantage from Poisoned · Condition penalty -2");
    expect(html).toContain("Roll initiative 2d20kl1; Disadvantage from Poisoned");
    expect(html).toContain("Check · Disadvantage");
    expect(sourcedD20Description({ formula: "0" })).toBe("");
  });
});
