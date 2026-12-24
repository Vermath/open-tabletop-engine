import type { AreaSpell, AreaSpellOffer, AreaSpellReview, AreaSpellTarget } from "@open-tabletop/api-contracts";
import { areaSpellProfile, directedSpellCount, seedState, tokenCenter, type Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdCompendiumEntry } from "../../../../packages/system-sdk/src/index.js";
import { actorActionOptions } from "../actor-sheet-data.js";
import { aimToken, allocate, allocationTargets } from "./allocation.js";
import { chosenCounters, isAutomation, lingeringRules, replaceTarget, reviewProblem, spellCosts } from "./choices.js";
import { AreaSpellLauncher, PendingAreaSpells, SpellTable } from "./launcher.js";
import { SpellOutcome } from "./outcome.js";
import { eligibleShields, SpellInvitations } from "./reactions.js";

const state = seedState();
const caster = { ...state.actors[0]!, data: {
  class: "Wizard", level: 7, spellSlots: { level3: { current: 0, max: 3 }, level4: { current: 1, max: 1 } },
} };
function learn(id: string): Item {
  const source = dnd5eSrdCompendiumEntry(id)!;
  return { campaignId: caster.campaignId, systemId: caster.systemId, createdAt: caster.createdAt, updatedAt: caster.updatedAt,
    actorId: caster.id, type: "spell", id, name: source.name,
    data: { ...source.data, compendiumId: id, prepared: true } };
}
const spell = learn("fireball");
const target: AreaSpellTarget = {
  actorId: "ward", tokenId: "guard", clear: 4, cover: "none", visible: true, saveFormula: "1d20+3", sculpt: true,
};
const revision = "2026-12-15T01:01:01.000Z";
const offer: AreaSpellOffer = { actorId: "defender", invited: true, invitedAt: revision, dc: 14, slots: [3, 4, "pact"] };
const review: AreaSpellReview = {
  casterId: caster.id, level: 4, damageType: "fire", formula: "9d6", ability: "dexterity", dc: 15, distance: 80, range: 150,
  blocked: false, obscured: false, inCombat: true, ignored: 0, targets: [target], counters: [],
  aim: {
    sceneId: "room", casterTokenId: "mage", spellItemId: spell.id, point: { x: 650, y: 300 }, slot: 4,
    expectedSceneUpdatedAt: revision, expectedActorUpdatedAt: revision,
    expectedItemUpdatedAt: revision, expectedTokenUpdatedAt: revision,
  },
};

describe("tabletop area spells", () => {
  it("exposes only supported, prepared spells at a live table", () => {
    const button = (item: Item) => renderToStaticMarkup(<SpellTable.Provider value={{ pending: 0, replies: 0, open: vi.fn() }}>
      <AreaSpellLauncher item={item} />
    </SpellTable.Provider>);
    expect(renderToStaticMarkup(<AreaSpellLauncher item={spell} />)).toBe("");
    expect(button(spell)).toContain("Cast on map");
    expect(button({ ...spell, data: { ...spell.data, prepared: false } })).toBe("");
    for (const id of ["ray-of-frost", "shocking-grasp", "sacred-flame", "blight", "inflict-wounds"]) {
      expect(button(learn(id))).toContain("Cast on map");
    }
    expect(button(learn("produce-flame"))).toBe("");
    expect(button(learn("light"))).toBe("");
  });

  it("shows scaled cantrip damage and the attack on earlier catalog grants", () => {
    const frost = learn("ray-of-frost");
    delete frost.data.spellAttack;
    const options = actorActionOptions(caster, [frost, learn("sacred-flame")]);
    expect(options.find(row => row.rollId === "spell-ray-of-frost-damage")?.description).toContain("2d8");
    expect(options.find(row => row.rollId === "spell-ray-of-frost-attack")?.description).toContain("1d20");
    expect(options.find(row => row.rollId === "spell-sacred-flame-damage")?.description).toContain("2d8");
    expect(options.some(row => row.rollId === "spell-sacred-flame-attack")).toBe(false);
  });

  it("retains a depleted base slot, exposes actual higher pools and treats cantrips independently", () => {
    expect(spellCosts(caster, spell, { itemId: spell.id })).toEqual([
      { slot: 3, label: "Level 3 slot · 0/3 left", empty: true },
      { slot: 4, label: "Level 4 slot · upcast · 1/1 left", empty: false },
    ]);
    expect(spellCosts(caster, learn("acid-splash"), { itemId: "acid-splash" })).toEqual([
      { slot: 0, label: "Cantrip · no slot", empty: false },
    ]);
  });

  it("shows the exact free use next to standard slots only when the sheet grants it", () => {
    const missile = learn("magic-missile");
    const key = "backgroundMagicInitiate";
    Object.assign(missile.data, { freeCastResource: key, freeCastResourceLabel: "Magic Initiate" });
    const quickRoll = { id: "spell-" + missile.id + "-damage", label: missile.name, formula: "3d4+3" };
    const launch = { itemId: missile.id, quickRoll: { ...quickRoll, metadata: { freeCastResource: key } } };
    const sheet = (current: number) => ({ ...caster, data: { ...caster.data, resources: { [key]: { current, max: 1 } } } });
    expect(spellCosts(sheet(1), missile, launch).at(-1)).toEqual({
      slot: "feature", label: "Magic Initiate · no slot · 1/1 left", empty: false,
    });
    expect(spellCosts(sheet(0), missile, launch).at(-1)).toMatchObject({ slot: "feature", empty: true });
    expect(spellCosts(sheet(1), missile, { ...launch, quickRoll }).map(option => option.slot)).toEqual([1, 3, 4]);
    const interrupted = renderToStaticMarkup(<SpellOutcome name={id => id} applied review={{
      ...review, aim: { ...review.aim, slot: "feature" },
    }} result={{ countered: true, attempts: [], impacts: [] }} />);
    expect(interrupted).toContain("Spell interrupted");
    expect(interrupted).toContain("Feature use · no slot");
    expect(interrupted).not.toContain("No spell slot spent");
  });

  it("requires an explicit reason to overrule range or cover and drops stale checks when a target becomes ineligible", () => {
    const far = { ...review, distance: 152 };
    expect(reviewProblem(far, {}, "fast")).toContain("Allow");
    expect(reviewProblem(far, { allowPosition: true }, "fast")).toContain("GM note");
    expect(reviewProblem(far, { allowPosition: true, note: "Distance corrected" }, "fast")).toBeUndefined();
    const result = replaceTarget({}, target, { cover: "half", save: "success", concentration: "failure", damage: 0 });
    expect(reviewProblem(review, result, "review")).toContain("GM note");
    expect(replaceTarget(result, target, { cover: "total" }).targets).toEqual([{ actorId: "ward", cover: "total" }]);
    expect(replaceTarget(result, target, { exclude: true }).targets).toEqual([{ actorId: "ward", cover: "half", exclude: true }]);
    const sculpt = replaceTarget(result, target, { cover: undefined, save: "sculpt" });
    expect(sculpt.targets).toEqual([{ actorId: "ward", save: "sculpt" }]);
    expect(reviewProblem(review, sculpt, "review")).toBeUndefined();
    expect(reviewProblem(review, { targets: Array(6).fill(sculpt.targets?.[0]) }, "review")).toContain("5 creatures");
  });

  it("requires typed table dice and clears individual amounts when a creature becomes covered", () => {
    const components = [{ damageType: "fire", formula: "20d6" }, { damageType: "bludgeoning", formula: "20d6" }];
    const spell = { ...review, components };
    const fire = { damageType: "fire", amount: 0 };
    const bludgeoning = { damageType: "bludgeoning", amount: 75 };
    const first = replaceTarget({ components: [fire], note: "Table dice" }, target, { save: "success", components: [fire] });
    expect(reviewProblem(spell, first, "manual")).toContain("shared damage");
    expect(reviewProblem(spell, { ...first, components: [fire, bludgeoning] }, "manual")).toBeUndefined();
    expect(replaceTarget(first, target, { cover: "total" }).targets).toEqual([{ actorId: "ward", cover: "total" }]);
    expect(reviewProblem(spell, { components: [fire] }, "review")).toContain("GM note");
  });

  it("reports each damage type and distinguishes active blindness from a manual reminder", () => {
    const impact = {
      actorId: "ward", hpBefore: 40, hpAfter: 37, incoming: 6, damage: 3, absorbed: 0, cover: "none" as const, defense: "by type",
      components: [
        { damageType: "fire", amount: 6, adjustedAmount: 3, defense: "resistance" },
        { damageType: "bludgeoning", amount: 0, adjustedAmount: 0, defense: "normal" },
      ],
    };
    const result = { countered: false, attempts: [], damage: 12, impacts: [
      { ...impact, condition: "blinded" as const }, { ...impact, actorId: "off", condition: "manual" as const },
    ] };
    const text = renderToStaticMarkup(<SpellOutcome result={result} review={review} name={s => s} applied />);
    expect(text).toContain("6 fire · resistance → 3");
    expect(text).toContain("Blinded · repeat CON save");
    expect(text).toContain("Track Blinded manually");
  });

  it("says what a spell that stays will do, and counts who it caught when there is no damage", () => {
    expect(lingeringRules("web")).toBe("Concentration, up to 1 hour. The GM is asked to resolve it when a creature enters or starts a turn there. The ground inside is difficult terrain.");
    expect(lingeringRules("spirit-guardians")).toContain("It moves with the caster.");
    expect(lingeringRules("fireball")).toBeUndefined();
    const impact = { hpBefore: 40, hpAfter: 40, incoming: 0, damage: 0, absorbed: 0, cover: "none" as const, defense: "normal" };
    const save = { total: 9, dc: 15, passed: false, formula: "1d20" };
    const web = { ...review, formula: "0", targets: [target, { ...target, actorId: "off" }, { ...target, actorId: "ooze" }] };
    const text = renderToStaticMarkup(<SpellOutcome name={s => s} review={web} applied result={{ countered: false, attempts: [], damage: 0, impacts: [
      { ...impact, actorId: "ward", save, condition: "restrained", note: "Breaks free" },
      { ...impact, actorId: "off", save: { ...save, total: 18, passed: true } },
      { ...impact, actorId: "ooze", save, condition: "immune" },
    ] }} />);
    expect(text).toContain("1 caught · 2 got away");
    expect(text).toContain("Breaks free");
    expect(text).toContain("Immune to the condition");
    expect(text).not.toMatch(/ HP|incoming/);
  });

  it("opens spells that only have an effect, with their slots", () => {
    const button = renderToStaticMarkup(<SpellTable.Provider value={{ pending: 0, replies: 0, open: vi.fn() }}>
      {["web", "misty-step", "spiritual-weapon"].map(id => <AreaSpellLauncher key={id} item={learn(id)} />)}
    </SpellTable.Provider>);
    expect(button.match(/Cast on map/g)).toHaveLength(3);
    expect(spellCosts(caster, learn("web"), { itemId: "web" }).map(row => row.slot)).toContain(4);
    expect(reviewProblem({ ...review, formula: "0", targets: [{ ...target, automaticFailure: true }] }, { note: "Table dice" }, "manual")).toBeUndefined();
  });

  it("allows a physical zero, honors automatic failures and does not require a damage amount for a stopped cast", () => {
    expect(isAutomation("off")).toBe(false);
    expect(reviewProblem(review, {}, "manual")).toContain("shared damage");
    expect(reviewProblem(review, { damage: 0 }, "manual")).toContain("save outcome");
    expect(reviewProblem({ ...review, targets: [{ ...target, automaticFailure: true }] }, { damage: 0, note: "Table dice" }, "manual")).toBeUndefined();
    expect(reviewProblem(review, { counters: [{ actorId: "npc", slot: 3 }] }, "manual")).toContain("Constitution");
    expect(reviewProblem(review, { counters: [{ actorId: "npc", slot: 3, save: "failure" }], note: "Physical dice" }, "manual")).toBeUndefined();
  });

  it("does not disclose the spell in an invitation or silently spend a different slot as reactions arrive", () => {
    const invited: AreaSpell = { campaignId: caster.campaignId, id: "pending", stage: "invited",
      createdAt: revision, updatedAt: revision, offers: [offer] };
    const markup = renderToStaticMarkup(<SpellTable.Provider value={{ pending: 1, replies: 1, open: vi.fn() }}>
      <PendingAreaSpells /><SpellInvitations entry={invited} name={() => "Player"} busy={false} send={vi.fn()} />
    </SpellTable.Provider>);
    expect(markup).toContain("React to spell");
    expect(markup).toContain("Use Counterspell");
    expect(markup).toContain("Pact Magic");
    expect(markup).not.toMatch(/Fireball|ward|9d6/i);
    const owner = renderToStaticMarkup(<SpellInvitations entry={{ ...invited, mine: true, spellName: "Fireball" }}
      name={() => "Another hero"} busy={false} send={vi.fn()} />);
    expect(owner).toContain("Use Counterspell");
    expect(owner).toContain("Withdraw spell");
    const accepted = { ...offer, player: true, choice: "pact" as const };
    const offers = [accepted, { ...offer, actorId: "other", choice: "pass" as const }];
    const order = [{ actorId: "npc", slot: 4 }];
    const counters = chosenCounters(offers, order, []);
    expect(counters).toEqual([...order, { actorId: "defender", slot: "pact" }]);
    expect(chosenCounters(offers, order, ["defender"])).toEqual(order);
    expect(chosenCounters(offers, counters, [])).toEqual(counters);
    const pending = { ...review, counters: [accepted] };
    expect(reviewProblem(pending, {}, "fast")).toContain("skipped reactions");
    expect(reviewProblem(pending, { counters }, "fast")).toBeUndefined();
  });

  it("distinguishes previewed shifts in temporary HP, death saves and broken concentration from an applied cast", () => {
    const markup = renderToStaticMarkup(<SpellOutcome name={id => id} applied={false} review={review}
      result={{ countered: false, attempts: [], damage: 22, impacts: [{
        actorId: "Ward", cover: "half", damage: 11, incoming: 22, defense: "resistance", hpBefore: 7, hpAfter: 0,
        absorbed: 1, lifeState: "unconscious", deathSaveFailures: 1, concentration: { passed: false, automatic: true },
        save: { passed: false, dc: 15, total: 13 }, linkedActorIds: ["Sentry"],
      }] }} />);
    for (const label of ["Preview only", "7 → 0 HP", "1 absorbed", "resistance", "failed death saves 1/3",
      "Concentration broken", "Linked effects removed · Sentry", "13 vs DC 15"]) expect(markup).toContain(label);
  });
});

describe("directed spell controls", () => {
  it("uses calibrated token footprints, avoids double spending on duplicate tokens and invalidates moved targets", () => {
    const a = { ...state.tokens[0]!, actorId: "a" };
    const copy = { ...a, id: "a2", x: a.x + 500 };
    const b = { ...a, actorId: "b", id: "b", x: a.x + 200 };
    expect(aimToken([a, b], tokenCenter(b))).toBe(b);
    expect(aimToken([a, b], tokenCenter(copy))).toBeUndefined();
    const targets = allocate(allocate([], a, 2, 3), b, 1, 3);
    expect(allocate(targets, b, 1, 3)).toBe(targets);
    expect(allocate(targets, copy, 1, 4)).toBe(targets);
    expect(allocate(targets, b, -1, 3)).toEqual([{ token: a, count: 2 }]);
    expect(allocate(targets, copy, 1, 1)).toEqual([{ token: copy, count: 1 }]);
    const assignments = targets.map(({ token, count }) => ({ tokenId: token.id, expectedUpdatedAt: token.updatedAt, count }));
    expect(allocationTargets([b, a], assignments)).toEqual(targets);
    expect(allocationTargets([{ ...a, updatedAt: "changed" }], assignments)).toEqual([]);
  });

  it("scales darts and rays by the slot, beams by total level and regular attacks by damage only", () => {
    const count = (id: string, slot: number, level: number) => directedSpellCount(areaSpellProfile(learn(id))!, slot, level);
    expect(count("magic-missile", 3, 6)).toBe(5);
    expect(count("scorching-ray", 5, 11)).toBe(6);
    expect([4, 5, 10, 11, 16, 17].map(level => count("eldritch-blast", 0, level))).toEqual([1, 2, 2, 3, 3, 4]);
    expect(count("fire-bolt", 0, 18)).toBe(1);
    expect(spellCosts(caster, learn("scorching-ray"), { itemId: "scorching-ray" })).toContainEqual(
      expect.objectContaining({ slot: 4, empty: false }));
  });

  it("requires complete manual d20s, respects cover exclusion and keeps automatic damage possible", () => {
    const attack = { ...target, strike: { count: 2, distance: 40, ac: 15, formula: "1d20+9" } };
    const cast: AreaSpellReview = { ...review, targets: [attack], directed: { unit: "ray", shields: [] } };
    const partial = replaceTarget({}, attack, { strikes: [{ index: 1, natural: 1 }] });
    expect(reviewProblem(cast, partial, "review")).toMatch(/natural d20/);
    expect(reviewProblem(cast, {}, "manual")).toMatch(/each attack/);
    const filled = replaceTarget({}, attack, { strikes: [{ index: 1, natural: 1, total: 10 }, { index: 2, natural: 20, total: 29 }] });
    expect(reviewProblem(cast, filled, "manual")).toContain("GM note");
    expect(reviewProblem(cast, { ...filled, note: "Printed card" }, "manual")).toBeUndefined();
    expect(replaceTarget(filled, attack, { cover: "total" }).targets).toEqual([{ actorId: "ward", cover: "total" }]);
  });

  it("shows Shield on a rolled hit only, without leaking the map or the original action to its owner", () => {
    const shield = { actorId: "ward", slots: [2], invited: true, reaction: "shield" as const, player: true };
    const cast: AreaSpellReview = { ...review, directed: { unit: "dart", shields: [shield] } };
    expect(eligibleShields(cast)).toEqual([]);
    const result = { countered: false, attempts: [], impacts: [], shieldTargets: ["ward"] };
    expect(eligibleShields({ ...cast, result })).toEqual([shield]);
    const invitation: AreaSpell = {
      id: "shot", campaignId: "room", createdAt: revision, updatedAt: revision, stage: "rolled", offers: [shield],
    };
    const html = renderToStaticMarkup(<SpellInvitations entry={invitation} name={() => "Defender"} send={vi.fn()} busy={false} />);
    expect(html).toContain("Use Shield");
    expect(html).not.toMatch(/Fireball|Counterspell|9d6/);
  });
});
