import type { Actor, Combat, CombatLegendaryActionPrompt, Dnd5eSrdLegendaryActionUse } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { apiPost } from "./api.js";
import { recordLegendaryActionSpend } from "./legendary-action-client.js";
import { legendaryAuditLabel, LegendaryChoicesEditor, LegendaryStrikeReview, legendaryTargets } from "./legendary-action-review.js";
import { newDamageDraft } from "./typed-damage-plan.js";

vi.mock("./api.js", () => ({ apiPost: vi.fn() }));

const now = "2026-09-02T01:30:00.000Z";
const actor = (id: string, name: string): Actor => ({
  id, name, campaignId: "table", type: "character", systemId: "dnd-5e-srd", permissions: {},
  data: { hp: { current: 50, max: 50 } }, createdAt: now, updatedAt: now,
});
const dragon = actor("dragon", "Ash");
const hero = actor("hero", "Nyx");
const actors = [dragon, hero];
const strike = { name: "Rend", mode: "advantage" as const, targetActorId: hero.id, expectedTargetUpdatedAt: now };
const components = [{ formula: "2d10+8", amount: 20, damageType: "slashing" }, { formula: "4d4", amount: 9, damageType: "fire" }];
const prompt: CombatLegendaryActionPrompt = {
  id: "legend", actorId: dragon.id, combatantId: dragon.id, actorName: dragon.name,
  atTurnEnd: true, options: ["Pounce"], round: 1, afterTurnIndex: 0, resolution: "reviewed-manual",
  maximumUses: 3, remainingUses: 3, inLairUses: 4, createdAt: now, updatedAt: now,
  strikes: [{ optionName: "Pounce", name: "Rend", attackBonus: 14, range: "10 ft", reminder: "Review movement.", components }],
};
const combat: Combat = {
  id: "duel", campaignId: "table", round: 1, turnIndex: 0, active: true, createdAt: now, updatedAt: now,
  turnPresentation: { legendaryAction: prompt },
  combatants: [hero, dragon].map(({ id, name }, index) => ({ id, name, actorId: id, tokenId: id, initiative: 10 - index, defeated: false })),
};
const use: Dnd5eSrdLegendaryActionUse = {
  id: "use", actorId: dragon.id, optionName: "Pounce", cost: 1, round: 1, afterTurnIndex: 0,
  remainingUses: 3, maximumUses: 4, usedAt: now, usedByUserId: "gm",
  strike: { ...strike, attackBonus: 14, total: 34, dice: [1, 20], armorClass: 16, criticalHit: true, hit: true, components },
};

describe("legendary action review", () => {
  it("limits targeting to active private sheets here and flags a changed target", () => {
    const bystander = actor("other", "Outside combat");
    expect(legendaryTargets(combat, dragon.id, [...actors, bystander])).toEqual([hero]);
    expect(legendaryTargets(combat, dragon.id, [dragon, { ...hero, campaignId: "other" }])).toEqual([]);
    expect(legendaryTargets(combat, dragon.id, [Object.assign({ ...hero }, { redacted: true })])).toEqual([]);
    expect(legendaryTargets({ ...combat, combatants: combat.combatants.map((row) => ({ ...row, defeated: true })) }, dragon.id, actors)).toEqual([]);
    const html = renderToStaticMarkup(<LegendaryChoicesEditor prompt={prompt} option="Pounce"
      targets={[{ ...hero, updatedAt: "new" }]} choices={{ strike }} disabled={false} change={vi.fn()} />);
    expect(html).toContain("In lair");
    expect(html).toContain("Roll Rend (+14)");
    expect(html).toContain("The target changed");
  });

  it("hands mixed critical components to the reviewed damage editor only on a hit", () => {
    const draft = newDamageDraft(hero.id, { kind: "legendary", amount: 29, criticalHit: true, components });
    expect(draft).toMatchObject({
      recipients: [hero.id], mode: "components", criticalHit: true,
      components: [{ amount: "20", damageType: "slashing" }, { amount: "9", damageType: "fire" }],
    });
    expect(newDamageDraft(hero.id, { kind: "legendary", amount: 9, criticalHit: false, components: components.slice(1) }))
      .toMatchObject({ recipients: [hero.id], mode: "amount", damageType: "fire", amount: "9", criticalHit: false });
    const props = { actors, viewerId: "gm", tokens: [], canApply: true, onApplied: vi.fn(), close: vi.fn() };
    const html = renderToStaticMarkup(<LegendaryStrikeReview {...props} use={use} />);
    expect(html).toContain("20 slashing");
    expect(html).toContain('aria-label="Typed damage"');
    const miss = { ...use, strike: { ...use.strike!, hit: false, criticalHit: false, components: [] } };
    expect(renderToStaticMarkup(<LegendaryStrikeReview {...props} use={miss} />)).not.toContain("Typed damage");
    expect(legendaryAuditLabel({ ...use }, actors)).toBe("Round 1 · Ash · Pounce · 3 left · Nyx · 34 vs AC 16 · Critical hit · 20 slashing · 9 fire");
  });

  it("submits the reviewed opportunity and revisions, ignoring late receipts and stale combat", async () => {
    const onApplied = vi.fn();
    const input = {
      snapshot: { actors, combats: [combat] }, combat, prompt, optionName: "Pounce", cost: 1,
      choices: { inLair: true, strike }, isCurrent: () => true, onApplied, onError: vi.fn(),
    };
    const result = { use, combat, actor: dragon };
    vi.mocked(apiPost).mockResolvedValue(result);
    await expect(recordLegendaryActionSpend({ ...input, combat: { ...combat, updatedAt: "old" } })).rejects.toThrow(/changed/);
    expect(apiPost).not.toHaveBeenCalled();
    await expect(recordLegendaryActionSpend({ ...input, isCurrent: vi.fn().mockReturnValueOnce(true).mockReturnValue(false) })).resolves.toBeUndefined();
    expect(onApplied).not.toHaveBeenCalled();
    expect(await recordLegendaryActionSpend(input)).toEqual(use);
    expect(onApplied).toHaveBeenCalledOnce();
    expect(apiPost).toHaveBeenLastCalledWith("/api/v1/combats/duel/legendary-actions/dragon/spend", {
      inLair: true, strike, optionName: "Pounce", cost: 1, promptId: prompt.id, expectedActorUpdatedAt: now, expectedCombatUpdatedAt: now,
    }, { idempotencyKey: expect.stringMatching(/^legendary-action:/) });
  });
});
