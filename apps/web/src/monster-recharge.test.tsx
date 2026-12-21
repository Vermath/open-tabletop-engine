import type { Actor, Combat } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
});
