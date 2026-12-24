import { describe, expect, it } from "vitest";
import type { Actor, Scene, Token } from "@open-tabletop/core";
import {
  averageRoll, caughtInBlast, chooseBlast, givesUp, hesitates, monsterBlasts, type MonsterBlast, partyTrouble, type PilotCreature, targetAppeal,
} from "./monster-tactics.js";

const scene = { id: "s", gridType: "square", gridSize: 50, width: 1000, height: 1000, walls: [] } as unknown as Scene;
function piece(id: string, x: number, y: number, hp = 20, maxHp = 20, data: Record<string, unknown> = {}): PilotCreature {
  return { combatantId: id, hp, maxHp, actor: { id, data: { hp: { current: hp, max: maxHp }, ...data } } as unknown as Actor, token: { id: "t" + id, x: x * 50, y: y * 50, width: 50, height: 50, sceneId: "s" } as Token };
}
const breath: MonsterBlast = { rollId: "monster-breath-damage", label: "Breath", average: 15, shape: "cone", feet: 15, save: { ability: "dexterity", dc: 12 } };
const field = (self: PilotCreature, foes: PilotCreature[], allies: PilotCreature[] = [], style: "gentle" | "fair" | "tough" = "fair") =>
  ({ scene, self, foes, allies, style, pressure: new Map<string, number>() });

describe("monster tactics", () => {
  it("reads dice well enough to compare attacks", () => {
    expect(averageRoll("2d6+4")).toBe(11);
    expect(averageRoll("1d4-1")).toBe(1.5);
    expect(averageRoll(undefined)).toBe(0);
  });

  it("finds area attacks with a save and leaves the rest alone", () => {
    const roll = (id: string, metadata: Record<string, unknown>) => ({ id, label: "X Damage", formula: "4d6", metadata });
    const save = { ability: "dexterity", dc: 13 };
    expect(monsterBlasts([
      roll("monster-breath-damage", { save, range: "30-foot cone" }), roll("monster-swallow-damage", { save, range: "5 ft." }), roll("item-axe-damage", { save, range: "30-foot cone" }),
    ])).toEqual([{ rollId: "monster-breath-damage", label: "X", average: 14, shape: "cone", feet: 30, save }]);
  });

  it("catches creatures in front and nobody behind", () => {
    const self = piece("dragon", 5, 5), front = piece("a", 7, 5), beside = piece("b", 7, 6), behind = piece("c", 3, 5), far = piece("d", 12, 5);
    expect(caughtInBlast(scene, self.token, front.token, breath, [front, beside, behind, far]).map((row) => row.actor.id)).toEqual(["a", "b"]);
    expect(caughtInBlast(scene, self.token, front.token, { ...breath, shape: "emanation" }, [front, beside, behind, far]).map((row) => row.actor.id)).toEqual(["a", "b", "c"]);
  });

  it("stops at a solid wall", () => {
    const self = piece("dragon", 5, 5), front = piece("a", 7, 5), open = piece("b", 5, 7);
    const walled = { ...scene, walls: [{ id: "w", x1: 325, y1: 0, x2: 325, y2: 1000, kind: "wall", blocksMovement: true, blocksVision: true }] } as unknown as Scene;
    expect(caughtInBlast(walled, self.token, front.token, breath, [front])).toEqual([]);
    expect(caughtInBlast(walled, self.token, open.token, { ...breath, shape: "emanation" }, [front, open]).map((row) => row.actor.id)).toEqual(["b"]);
    expect(chooseBlast({ ...field(self, [front]), scene: walled }, [breath])).toBeUndefined();
  });

  it("never breathes on its friends, and only a hard fight wipes out a weak pair", () => {
    const self = piece("dragon", 5, 5), a = piece("a", 7, 5), b = piece("b", 7, 6);
    expect(chooseBlast(field(self, [a, b]), [breath])?.caught).toHaveLength(2);
    expect(chooseBlast(field(self, [a], [b]), [breath])).toBeUndefined();
    const weak = [piece("a", 7, 5, 5), piece("b", 7, 6, 5)];
    expect(chooseBlast(field(self, weak), [breath])).toBeUndefined();
    expect(chooseBlast(field(self, weak, [], "tough"), [breath])?.caught).toHaveLength(2);
  });

  it("prefers a fresh target unless the fight is meant to be hard", () => {
    const self = piece("ogre", 5, 5), hurt = piece("hurt", 6, 5, 3), fresh = piece("fresh", 4, 5);
    for (const style of ["gentle", "fair"] as const) expect(targetAppeal(field(self, [hurt, fresh], [], style), hurt)).toBeLessThan(targetAppeal(field(self, [hurt, fresh], [], style), fresh));
    expect(targetAppeal(field(self, [hurt, fresh], [], "tough"), hurt)).toBeGreaterThan(targetAppeal(field(self, [hurt, fresh], [], "tough"), fresh));
  });

  it("goes for a helpless target last, unless the fight is meant to be hard", () => {
    const self = piece("ogre", 5, 5), stunned = piece("stunned", 6, 5, 20, 20, { conditions: ["stunned"] }), fresh = piece("fresh", 4, 5);
    for (const style of ["gentle", "fair"] as const) expect(targetAppeal(field(self, [stunned, fresh], [], style), stunned)).toBeLessThan(targetAppeal(field(self, [stunned, fresh], [], style), fresh));
    expect(targetAppeal(field(self, [stunned, fresh], [], "tough"), stunned)).toBe(targetAppeal(field(self, [stunned, fresh], [], "tough"), fresh));
  });

  it("eases off a losing party, never in a hard fight, and never everyone at once", () => {
    const self = piece("ogre", 5, 5), last = piece("last", 6, 5, 5);
    expect(partyTrouble(field(self, [last]), 4)).toBe(2);
    expect(partyTrouble(field(self, [last], [], "tough"), 4)).toBe(0);
    expect(partyTrouble(field(self, [piece("a", 1, 1), piece("b", 1, 2)]), 2)).toBe(0);
    expect([0, 1, 2].map((place) => hesitates(2, 1, place)).filter(Boolean)).toHaveLength(2);
    expect(hesitates(0, 2, 2)).toBe(false);
  });

  it("lets beaten creatures surrender or run, but not the mindless", () => {
    const goblin = (hp: number, intelligence: number, creatureType = "Humanoid") => piece("g", 1, 1, hp, 20, { attributes: { intelligence }, monster: { statBlock: { creatureType } } });
    expect(givesUp(field(goblin(5, 10), []), 4)).toBe("surrender");
    expect(givesUp(field(goblin(5, 3), []), 4)).toBe("flee");
    expect(givesUp(field(goblin(15, 10), []), 4)).toBeUndefined();
    expect(givesUp(field(goblin(5, 10, "Undead"), []), 4)).toBeUndefined();
    expect(givesUp(field(goblin(5, 10), [], [], "tough"), 4)).toBeUndefined();
  });
});
