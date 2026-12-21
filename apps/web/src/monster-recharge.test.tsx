import type { Actor, Combat } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createActionPreviewFingerprint } from "./action-preview-state.js";
import { actorActionRequest } from "./actor-action-review.js";
import { tableRechargeOffer } from "./actor-recharge.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { matchesRechargeDie, MonsterRecharge } from "./monster-recharge.js";

const common = { campaignId: "lair", createdAt: "2026-01-01", updatedAt: "2026-01-02" };
const combat: Combat = {
  ...common, id: "duel", round: 3, turnIndex: 0, active: true,
  combatants: [{ id: "turn", tokenId: "token", actorId: "dragon", name: "Cinder", initiative: 19, defeated: false }],
};
const actor: Actor = { ...common, id: "dragon", name: "Cinder", permissions: {}, systemId: "dnd-5e-srd", type: "monster", data: {} };
const check = { round: 3, combatId: "duel", rollId: "die", total: 5, label: "Fire Breath", succeeded: true };
function view(change: Partial<typeof check>, available: boolean, encounter: Partial<Combat> = {}) {
  const recharge = { breath: { recharge: "5-6", available, turnCheck: { ...check, ...change } } };
  return renderToStaticMarkup(<MonsterRecharge combat={{ ...combat, ...encounter }}
    actor={{ ...actor, data: { rulesEngine: { recharge } } }} />);
}

describe("GM recharge receipt", () => {
  it("distinguishes a spent success from a failed check", () => {
    expect(view({}, true)).toContain("Rolled 5 on 1d6 · Recharged");
    expect(view({}, true)).toContain("Verify Fire Breath recharge");
    expect(view({}, false)).toContain("Recharged · Used again");
    expect(view({ succeeded: false, total: 3 }, false)).toContain("Rolled 3 on 1d6 · Did not recharge");
  });

  it("omits invalid, redacted, stale, inactive or off-turn evidence", () => {
    expect(view({ total: 7 }, false)).toBe("");
    expect(view({ combatId: "elsewhere" }, true)).toBe("");
    expect(view({ round: 2 }, true)).toBe("");
    expect(view({}, true, { active: false })).toBe("");
    expect(view({}, true, { turnPresentation: {} })).toBe("");
    expect(renderToStaticMarkup(<MonsterRecharge actor={actor} combat={combat} />)).toBe("");
  });

  it("binds verification to this roll, its formula and both recorded and replayed totals", () => {
    const result = { formula: "1d6", rollId: "die", verified: true, expected: { total: 5 }, recomputed: { total: 5 } };
    expect(matchesRechargeDie(result, "die", 5)).toBe(true);
    for (const changes of [{ formula: "1d8" }, { rollId: "old" }, { verified: false },
      { expected: { total: 3 } }, { recomputed: { total: 2 } }, { recomputed: undefined }]) {
      expect(matchesRechargeDie({ ...result, ...changes }, "die", 5)).toBe(false);
    }
  });

  it("offers a ruling only for a spent d6 power on this turn, including the original cost of a rechargeable attack", () => {
    const breath: ActorSheetQuickRoll = { id: "monster-fire-breath-damage", label: "Fire Breath Damage", formula: "1d6", metadata: { recharge: "5-6" } };
    const offer = (changes = {}, roll = breath) => {
      const value = { recharge: "5-6", available: false, turnCheck: { ...check, total: 2, succeeded: false }, ...changes };
      const data = { rulesEngine: { recharge: { "monster-fire-breath-damage": value, "monster-gore-damage": value } } };
      return tableRechargeOffer({ ...actor, data }, combat, roll);
    };
    expect(offer()).toEqual({ label: "Fire Breath", total: 2, threshold: "5-6" });
    expect(offer({ available: true })).toBeUndefined();
    expect(offer({ spentCombatId: combat.id, spentRound: combat.round })).toBeUndefined();
    expect(offer({ recharge: "2/day" }, { ...breath, metadata: { recharge: "2/day" } })).toBeUndefined();
    expect(offer({}, { ...breath, id: "monster-gore-damage", metadata: { ...breath.metadata, activation: "on-hit" } })).toBeUndefined();
    expect(offer({}, { ...breath, id: "monster-gore-attack", label: "Gore Attack", metadata: { rechargeOnAttack: "5-6" } })?.label).toBe("Gore");
  });

  it("invalidates a preview on a new table roll and sends only an explicit ruling", () => {
    const input = { campaignId: actor.campaignId, actorId: actor.id, actorUpdatedAt: actor.updatedAt, systemId: actor.systemId,
      rollId: "monster-fire-breath-damage", targetActorId: "target", applyEffect: false, consumeResources: true };
    const replace = { ...input, rechargeCheck: 6 };
    expect(createActionPreviewFingerprint(input)).not.toBe(createActionPreviewFingerprint(replace));
    expect(actorActionRequest(input.rollId, actor.updatedAt, replace, "gm_only")).toMatchObject({ rechargeCheck: 6 });
    expect(actorActionRequest(input.rollId, actor.updatedAt, input, "gm_only")).not.toHaveProperty("rechargeCheck");
  });
});
