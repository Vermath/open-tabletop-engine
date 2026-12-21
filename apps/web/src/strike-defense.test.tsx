import type { StrikeDefense } from "@open-tabletop/api-contracts";
import { seedState, type Combat, type CombatAction } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defenseForSeat, pendingDefenseCount } from "./strike-defense-access.js";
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
    expect(pendingDefenseCount(combat, [actor], actor.ownerUserId, false)).toBe(1);
    expect(pendingDefenseCount(combat, [actor], "other", false)).toBe(0);
    expect(pendingDefenseCount(combat, [], "gm", true)).toBe(1);
    const stale = { ...combat, updatedAt: "new turn" };
    expect(pendingDefenseCount(stale, [actor], actor.ownerUserId, false)).toBe(0);
    expect(pendingDefenseCount(stale, [], "gm", true)).toBe(1);
    expect(pendingDefenseCount({ ...combat, active: false }, [actor], "gm", true)).toBe(0);
    expect(defenseForSeat(action, [{ ...actor, ownerUserId: "other" }], actor.ownerUserId, false)).toBeUndefined();
    expect(defenseForSeat({ ...action, status: "confirmed" }, [actor], "gm", true)).toBeUndefined();
    const answered: CombatAction = { ...action, defense: { ...defense, choice: "pass" } };
    expect(pendingDefenseCount({ ...combat, actions: [answered] }, [actor], actor.ownerUserId, false)).toBe(0);
    expect(pendingDefenseCount({ ...combat, actions: [answered] }, [actor], "gm", true)).toBe(1);
  });

  it("keeps the choice unselected and explains sight, Reaction costs and manual redirection", () => {
    const html = card();
    expect(html).toContain("Defense for Keeper");
    expect(html).toContain("Incoming attack");
    expect(html).toContain("Only GM confirmation spends a Reaction or a slot.");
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
  });

  it("explains recovery when the combat has changed and offers no stale controls", () => {
    const html = renderToStaticMarkup(<StrikeDefenseCard defense={defense} stale decideForPlayer busy={false} reply={vi.fn()} />);
    expect(html).toContain("The GM must reject this strike");
    expect(html).not.toMatch(/<button|<input|<select/);
  });

  it("shows just the saved decision and GM status when an answer is committed", () => {
    for (const [change, receipt] of [
      [{ choice: "shield", slot: "pact" }, "Shield · Pact Magic"],
      [{ choice: "shield", slot: 1 }, "Shield · Level 1"],
      [{ choice: "deflect", reduction: 12 }, "Deflect Attacks"],
      [{ choice: "dodge" }, "Uncanny Dodge"],
      [{ choice: "pass" }, "Pass"],
    ] as const) {
      const html = card(change);
      expect(html).toContain(receipt);
      if (change.choice === "deflect") expect(html).toContain("Reduction 12");
      expect(html).toContain("Awaiting GM confirmation");
      expect(html).not.toContain("type=\"radio\"");
    }
  });
});
