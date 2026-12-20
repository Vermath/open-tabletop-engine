import type { AreaSpell, AreaSpellOffer, AreaSpellReview, AreaSpellTarget } from "@open-tabletop/api-contracts";
import { seedState, type Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdCompendiumEntry } from "../../../../packages/system-sdk/src/index.js";
import { chosenCounters, isAutomation, replaceTarget, reviewProblem, spellCosts } from "./choices.js";
import { AreaSpellLauncher, PendingAreaSpells, SpellTable } from "./launcher.js";
import { SpellOutcome } from "./outcome.js";
import { SpellInvitations } from "./reactions.js";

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
    expect(button(learn("ray-of-frost"))).toBe("");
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
