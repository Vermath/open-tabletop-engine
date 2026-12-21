import type { StrikeDefense } from "@open-tabletop/api-contracts";
import { seedState, type Combat, type CombatAction } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { combatReviewPrompt, defenseForSeat } from "./strike-defense-access.js";
import { StrikeDefenseCard } from "./strike-defense.js";

const defense: StrikeDefense = {
  actorId: "keeper", actorName: "Keeper", shieldSlots: [1, 2, "pact"], uncannyDodge: true, deflectFormula: "1d10+5",
  summary: "Incoming attack",
};
function card(change: Partial<StrikeDefense> = {}, decideForPlayer = false) {
  return renderToStaticMarkup(<StrikeDefenseCard defense={{ ...defense, ...change }}
    decideForPlayer={decideForPlayer} busy={false} reply={vi.fn()} />);
}

describe("defensive reactions to a pending strike", () => {
  it("prompts only the defender and GM and drops a former owner's offer immediately", () => {
    const actor = { ...seedState().actors[0]!, id: defense.actorId, ownerUserId: "keeper-owner" };
    const action = { status: "pending_gm", campaignId: actor.campaignId, defense, expectedCombatUpdatedAt: "review" } as CombatAction;
    const combat = { active: true, actions: [action], updatedAt: "review" } as Combat;
    const prompt = { count: 1, defensesOnly: true };
    expect(combatReviewPrompt(combat, [actor], actor.ownerUserId, false)).toEqual(prompt);
    expect(combatReviewPrompt(combat, [actor], "other", false)).toBeUndefined();
    expect(combatReviewPrompt(combat, [], "gm", true)).toEqual(prompt);
    const stale = { ...combat, updatedAt: "new turn" };
    expect(combatReviewPrompt(stale, [actor], actor.ownerUserId, false)).toBeUndefined();
    expect(combatReviewPrompt(stale, [], "gm", true)).toEqual(prompt);
    expect(combatReviewPrompt({ ...combat, active: false }, [actor], "gm", true)).toBeUndefined();
    expect(defenseForSeat(action, [{ ...actor, ownerUserId: "other" }], actor.ownerUserId, false)).toBeUndefined();
    expect(defenseForSeat({ ...action, status: "confirmed" }, [actor], "gm", true)).toBeUndefined();
    const answered: CombatAction = { ...action, defense: { ...defense, choice: "pass" } };
    expect(combatReviewPrompt({ ...combat, actions: [answered] }, [actor], actor.ownerUserId, false)).toBeUndefined();
    expect(combatReviewPrompt({ ...combat, actions: [answered] }, [actor], "gm", true)).toEqual(prompt);
  });

  it("combines ordinary and defense reviews for the GM without counting other actions for the player", () => {
    const actor = { ...seedState().actors[0]!, id: defense.actorId, ownerUserId: "keeper-owner" };
    const ordinary = { id: "heal", status: "pending_gm", campaignId: actor.campaignId } as CombatAction;
    const combat = { active: true, updatedAt: "current", actions: [ordinary] } as Combat;
    expect(combatReviewPrompt(combat, [actor], actor.ownerUserId, false)).toBeUndefined();
    expect(combatReviewPrompt(combat, [], "gm", true)).toEqual({ count: 1, defensesOnly: false });
    combat.actions = [
      ordinary, { ...ordinary, id: "done", status: "confirmed" }, { ...ordinary, id: "refused", status: "rejected" },
      { ...ordinary, id: "strike", defense, expectedCombatUpdatedAt: combat.updatedAt },
    ];
    expect(combatReviewPrompt(combat, [actor], actor.ownerUserId, false)).toEqual({ count: 1, defensesOnly: true });
    expect(combatReviewPrompt(combat, [actor], "other", false)).toBeUndefined();
    expect(combatReviewPrompt(combat, [], "gm", true)).toEqual({ count: 2, defensesOnly: false });
  });

  it("keeps the choice unselected and explains sight, Reaction costs and manual redirection", () => {
    const html = card();
    expect(html).toContain("Defense for Keeper");
    expect(html).toContain("Incoming attack");
    expect(html).toContain("Only GM confirmation spends a Reaction.");
    expect(html).toContain("I can see the attacker.");
    expect(html).toContain("1d10+5");
    expect(html).toContain("redirected attack manually");
    expect(html).toContain("Keep the Reaction");
    expect(html).not.toContain("checked=");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Send defense/);
    const shieldOnly = card({ uncannyDodge: false, deflectFormula: undefined }, true);
    expect(shieldOnly).not.toMatch(/Uncanny Dodge|Deflect Attacks/);
    expect(shieldOnly).toContain("Rule for the defender");
    expect(shieldOnly).toContain("Ask the player first");
    expect(card({ shieldSlots: [] })).not.toContain("Shield");
    expect(card({ shieldSlots: ["feature"] })).toContain("Choose how to pay for Shield.");
  });

  it("explains recovery when the combat has changed and offers no stale controls", () => {
    const html = renderToStaticMarkup(<StrikeDefenseCard defense={defense} stale decideForPlayer busy={false} reply={vi.fn()} />);
    expect(html).toContain("The GM must reject this strike");
    expect(html).not.toMatch(/<button|<input|<select/);
  });

  it("shows just the saved decision and GM status when an answer is committed", () => {
    for (const [change, receipt] of [
      [{ choice: "shield", slot: "pact" }, "Shield · Pact Magic slot"],
      [{ choice: "shield", slot: "feature" }, "Shield · Feature use · no slot"],
      [{ choice: "shield", slot: 1 }, "Shield · Level 1 slot"],
      [{ choice: "deflect", reduction: 12 }, "Deflect Attacks"],
      [{ choice: "dodge" }, "Uncanny Dodge"],
      [{ choice: "pass" }, "Pass"],
    ] as const) {
      const html = card(change);
      expect(html).toContain(receipt);
      if (change.choice === "deflect") expect(html).toContain("Reduction 12");
      expect(html.includes("Uses a Reaction")).toBe(change.choice !== "pass");
      expect(html).toContain("Awaiting GM confirmation");
      expect(html).not.toContain("type=\"radio\"");
    }
  });
});
