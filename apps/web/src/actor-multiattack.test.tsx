import type { Actor, Combat } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdMonsterActorData, dnd5eSrdMonsterActionRolls, dnd5eSrdSheet, resolveDnd5eSrdAction,
} from "../../../packages/system-sdk/src/index.js";
import { actorActionOptions } from "./actor-sheet-data.js";
import { ActorMultiattack } from "./actor-multiattack.js";
import { turnAllowance } from "./actor-action-review.js";

const dates = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" };
const monster = (threat: string): Actor => ({
  ...dates, campaignId: "campaign", id: "beast", name: threat, permissions: {},
  systemId: "dnd-5e-srd", type: "monster", data: dnd5eSrdMonsterActorData(threat)!,
});
const bear = monster("brown-bear");
const combat: Combat = {
  ...dates, campaignId: "campaign", id: "fight", active: true, round: 3, turnIndex: 0,
  combatants: [{ id: "enemy", tokenId: "token", actorId: bear.id, name: "Beast", initiative: 18, defeated: false }],
};
const target = { ...monster("ape"), id: "prey" };

function view(actor: Actor, targetId = target.id, change: Partial<Combat> = {}) {
  const sheet = dnd5eSrdSheet(actor);
  return renderToStaticMarkup(<ActorMultiattack actor={actor} combat={{ ...combat, ...change }}
    profile={sheet.data.monsterMultiattack} actions={actorActionOptions(actor, [], sheet.quickRolls)}
    current="monster-claw-attack" targetId={targetId} select={() => undefined} />);
}

describe("Multiattack sheet assistance", () => {
  it("uses private sheet rolls and suppresses unavailable or hidden turns", () => {
    expect(view(bear)).toContain("Bite Attack");
    expect(view(bear)).toContain('aria-pressed="true">Claw Attack');
    expect(view(bear)).not.toContain("Bite Damage");
    expect(view(bear, target.id, { active: false })).toBe("");
    expect(view(bear, target.id, { turnPresentation: {} })).toBe("");
    expect(view(bear, target.id, { campaignId: "other" })).toBe("");
    expect(view(monster("gnoll-warrior"))).toBe("");
  });

  it("uses the unspent option and offers damage only for the right target", () => {
    const result = resolveDnd5eSrdAction({ actor: bear, combat,
      roll: dnd5eSrdMonsterActionRolls(bear).find((r) => r.label === "Bite Attack")!,
      targets: [{ actor: target, rollTotal: 24, naturalD20: 19 }] });
    expect(turnAllowance(result.action.ledger).after).toBe("0 Actions left · 1 Multiattack choice left");
    const after = { ...bear, data: result.actorUpdates.find((u) => u.actorId === bear.id)!.after };
    expect(view(after)).toContain("Bite Damage");
    expect(view(after)).not.toContain("Bite Attack");
    expect(view(after, "other")).not.toContain("Bite Damage");
    expect(view(after, "other")).toContain("Claw Attack");
    expect(view(after, target.id, { round: 4 })).toContain("Bite Attack");
  });

  it("lists only the specific replacement spell and no phantom effect for a damaging breath", () => {
    const dragon = monster("adult-gold-dragon");
    const sheet = dnd5eSrdSheet(dragon);
    const options = actorActionOptions(dragon, [], sheet.quickRolls);
    expect(options).toContainEqual(expect.objectContaining({ rollId: "monster-multiattack-spellcasting-effect", actionKind: "action" }));
    expect(options.map((option) => option.rollId)).not.toContain("monster-fire-breath-effect");
    expect(view(dragon)).toContain("Declare Guiding Bolt (level 2)");
    expect(view(dragon)).not.toContain("Spellcasting Effect");
  });
});
