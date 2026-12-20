import type { Actor, Combat } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { actorActionConsequenceReview, turnAllowance } from "./actor-action-review.js";
import { ActorTurnActions } from "./actor-turn-actions.js";

const times = { createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-02T00:00:00.000Z" };
const combat: Combat = {
  ...times, campaignId: "campaign", id: "fight", active: true, round: 3, turnIndex: 0,
  combatants: [{ id: "pc", tokenId: "token", actorId: "hero", name: "Hero", initiative: 18, defeated: false }],
};
const ledger = {
  actorId: "hero", round: 3, turnIndex: 2, actionsUsed: 1, actionSurgeGrants: 0,
  uses: [{ rollId: "item-hidden-weapon-attack", attack: { limit: 2, used: 1 } }],
};
const actor: Actor = {
  ...times, campaignId: "campaign", id: "hero", name: "Hero", permissions: {}, systemId: "dnd-5e-srd", type: "character",
  data: { rulesEngine: {
    actionEconomy: { standardActions: { fight: ledger }, bonusActions: { fight: { round: 3, rollId: "wind" } } },
    reactions: { fight: { round: 2, rollId: "reaction" } },
  } },
};
const view = (options: Partial<Combat> = {}, source = actor) =>
  renderToStaticMarkup(<ActorTurnActions combat={{ ...combat, ...options }} actor={source} />);

describe("the committed turn on an actor sheet", () => {
  it("keeps attacks and bonus actions spent across reordering, and reactions across rounds", () => {
    expect(view()).toContain("1 attack left");
    expect(view()).toContain("Bonus action</dt><dd>Used");
    expect(view()).not.toContain("hidden-weapon");
    const later = view({ round: 4 });
    expect(later).not.toContain("1 attack left");
    expect(later).toContain("Bonus action</dt><dd>Unused");
    expect(later).toContain("Reaction</dt><dd>Used");
  });

  it("does not infer the current turn through a filtered presentation or another table", () => {
    const hidden = view({ turnPresentation: {} });
    expect(hidden).toContain("Off turn");
    expect(hidden).not.toContain("Actions left");
    expect(hidden).not.toContain("1 attack left");
    expect(view({ active: false })).toBe("");
    expect(view({ campaignId: "other" })).toBe("");
    expect(view({}, { ...actor, systemId: "generic-fantasy" })).toBe("");
  });

  it("distinguishes projected remaining attacks and actions in the reviewed result", () => {
    const next = { ...ledger, actionSurgeGrants: 1 };
    expect(turnAllowance(next).after).toBe("1 Action left · 1 attack left");
    const review = actorActionConsequenceReview("Hero", { resolution: {
      commitMode: "preview", action: { label: "Sword", kind: "action", ledger },
    } });
    expect(review.sections.find((section) => section.id === "action")?.items)
      .toContainEqual({ label: "After this action", value: "0 Actions left · 1 attack left" });
    expect(turnAllowance({ ...ledger, uses: [{ rollId: "item-old-attack" }] }).attacks).toBe(0);
  });
});
