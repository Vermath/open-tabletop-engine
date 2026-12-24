import type { Actor, Combat, Item, Scene, Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { attackReach, currentTurn, fallen, movementLeft, pickTarget, turnSpent, turnTargets } from "./combat-turn.js";

const scene = { id: "scene", campaignId: "camp", gridType: "square", gridSize: 50, width: 1000, height: 500, walls: [], lights: [] } as unknown as Scene;
const piece = (id: string, column: number, disposition: Token["disposition"], more: Partial<Token> = {}) =>
  ({ id, actorId: "a-" + id, name: id, sceneId: "scene", x: column * 50, y: 0, width: 50, height: 50, disposition, layer: "player", metadata: {}, ...more }) as unknown as Token;
const person = (id: string, type: string, data: object = {}, ownerUserId?: string) =>
  ({ id: "a-" + id, campaignId: "camp", systemId: "dnd-5e-srd", type, name: id, ownerUserId, data: { hp: { current: 9, max: 9 }, speed: 30, ...data } }) as unknown as Actor;
const hero = piece("hero", 0, "friendly", { ownerUserIds: ["ann"] }), foe = piece("foe", 4, "hostile"), near = piece("near", 2, "hostile"), pal = piece("pal", 1, "friendly");
const tokens = [hero, foe, near, pal];
const actors = [person("hero", "character", {}, "ann"), person("foe", "monster", {}, "gm"), person("near", "monster", {}, "gm"), person("pal", "character", {}, "bob")];
const fight = (turn: Token, more: Partial<Combat> = {}) => ({
  id: "fight", campaignId: "camp", active: true, round: 2, turnIndex: 0, combatants: [{ id: "c", tokenId: turn.id, actorId: turn.actorId, name: turn.name, initiative: 1, defeated: false }], ...more,
}) as unknown as Combat;
const gm = { userId: "gm", permissions: ["combat.manage", "actor.update"] }, ann = { userId: "ann", permissions: [] };
const who = (turn: Token, seat: { userId: string; permissions: string[] }, more?: Partial<Combat>) => currentTurn(fight(turn, more), scene, tokens, actors, seat as Parameters<typeof currentTurn>[4])?.who;

describe("whose turn it is", () => {
  it("gives players their own creature and the GM everything nobody plays", () => {
    expect([who(hero, ann), who(hero, gm), who(foe, gm), who(foe, ann)]).toEqual(["me", "player", "me", "other"]);
  });

  it("leaves monsters to the AI until it stops", () => {
    expect(who(foe, gm, { monsterPilot: { userId: "gm", style: "fair" } })).toBe("ai");
    expect(who(hero, ann, { monsterPilot: { userId: "gm", style: "fair" } })).toBe("me");
    expect(who(foe, gm, { monsterPilot: { userId: "gm", style: "fair", problem: "Look at this" } })).toBe("me");
  });

  it("knows a GM's own monsters from creatures somebody plays", () => {
    const pilot = { monsterPilot: { userId: "gm", style: "fair" as const } };
    const owned = (ownerUserIds: string[], metadata = {}) => {
      const theirs = actors.map((row) => row.id === "a-foe" ? { ...row, ownerUserId: ownerUserIds[0] } : row);
      const token = { ...foe, ownerUserIds, metadata } as Token;
      return currentTurn(fight(token, pilot), scene, [token], theirs, gm as Parameters<typeof currentTurn>[4])?.who;
    };
    expect(owned(["gm"])).toBe("ai");
    expect(owned(["ann"])).toBe("player");
    expect(owned(["gm"], { dnd5eControlledCreatureId: "familiar" })).toBe("me");
  });

  it("has no turn once the fight is over or happens on another map", () => {
    expect(who(hero, ann, { active: false })).toBeUndefined();
    expect(currentTurn(fight(hero), { ...scene, id: "elsewhere" }, tokens, actors, ann)).toBeUndefined();
  });
});

describe("choosing a target", () => {
  const targets = turnTargets(scene, hero, tokens, new Set());

  it("lists the nearest foe first and friends last", () => {
    expect(targets.map((row) => [row.token.id, row.feet, row.foe])).toEqual([["near", 10, true], ["foe", 20, true], ["pal", 5, false]]);
    expect(turnTargets(scene, hero, tokens, new Set(["near", "pal"])).map((row) => row.token.id)).toEqual(["foe", "pal"]);
  });

  it("prefers a tap, then the person's own mark, then whoever is closest", () => {
    expect(pickTarget(targets, "ann")?.token.id).toBe("near");
    expect(pickTarget(turnTargets(scene, hero, [hero, near, { ...foe, targetedByUserIds: ["ann"] }], new Set()), "ann")?.token.id).toBe("foe");
    expect(pickTarget(targets, "ann", "pal")?.token.id).toBe("pal");
  });

  it("knows who is down from what this seat can read", () => {
    const hurt = [person("foe", "monster", { hp: { current: 0, max: 9 } }), person("near", "monster", { hp: undefined })];
    expect([...fallen(fight(hero, { combatants: [{ id: "x", tokenId: "pal", name: "pal", initiative: 1, defeated: true }] } as Partial<Combat>), tokens, hurt)]).toEqual(["pal", "foe"]);
  });
});

describe("what is left this turn", () => {
  it("counts the walk so far, and a Dash doubles the rest", () => {
    const walked = { ...hero, metadata: {} } as Token;
    expect(movementLeft(fight(hero), scene, walked, actors[0]!, false)).toEqual({ speed: 30, left: 30, dashing: false, canDash: true, dashTookAction: false });
    expect(movementLeft(fight(hero), scene, walked, actors[0]!, true).left).toBe(60);
  });

  it("pays for a Dash with the action", () => {
    const economy = (actionEconomy: object) => person("hero", "character", { rulesEngine: { actionEconomy } });
    const acted = (more: object) => economy({ standardActions: { fight: { round: 2, actorId: "a-hero", actionsUsed: 1, ...more } } });
    const walked = (feet: number) => ({ ...hero, metadata: { turnMovement: { turn: "fight:2:c", feet } } }) as Token;
    const plan = (actor: Actor, dash = true, feet = 0) => movementLeft(fight(hero), scene, walked(feet), actor, dash);
    expect(plan(actors[0]!)).toMatchObject({ left: 60, dashTookAction: true });
    // No action left means no Dash. A second action allows both.
    expect(plan(acted({}))).toMatchObject({ left: 30, dashing: false, canDash: false });
    expect(plan(acted({ actionSurgeGrants: 1 }))).toMatchObject({ left: 60, dashTookAction: true });
    expect(plan(economy({ standardActions: { fight: { round: 2, actorId: "a-hero", actionsUsed: 0, actionSurgeGrants: 1 } } }))).toMatchObject({ left: 60, dashTookAction: false });
    // The walk itself shows it, on every screen and after a reload.
    expect(plan(actors[0]!, false, 50)).toMatchObject({ left: 10, dashing: true, dashTookAction: true });
    // Some features Dash without an action.
    expect(plan(economy({ bonusActions: { fight: { round: 2, rollId: "feature-step-of-the-wind" } } }))).toMatchObject({ left: 60, dashTookAction: false });
  });

  it("reads the sheet's ledger for this round only", () => {
    const spent = (round: number, uses: object[] = []) => turnSpent(person("hero", "character", { rulesEngine: { actionEconomy: { standardActions: { fight: { round, actorId: "a-hero", actionsUsed: 1, actionSurgeGrants: 0, uses } } } } }), fight(hero));
    expect(spent(1).action).toBe(false);
    expect(spent(2).action).toBe(true);
    expect(spent(2, [{ rollId: "sword", attack: { limit: 2, used: 1 } }])).toMatchObject({ action: false, attacksLeft: 1 });
    // An Action Surge spent on something else doesn't use up the second swing.
    expect(spent(2, [{ rollId: "sword", attack: { limit: 2, used: 1 } }, { rollId: "potion" }])).toMatchObject({ action: false, attacksLeft: 1 });
  });
});

it("reads reach from weapons, stat blocks and spells", () => {
  const roll = (id: string, metadata: object = {}) => ({ id, label: id, formula: "1d20", metadata }) as unknown as ActorSheetQuickRoll;
  const spell = { id: "ray", actorId: "a-hero", type: "spell", name: "Ray", data: { range: "60 feet" } } as unknown as Item;
  expect(attackReach(actors[1]!, [], roll("monster-bite-attack", { attackType: "monster", range: "reach 10 ft." }))).toMatchObject({ measured: true, ranges: [{ maximum: 10 }] });
  expect(attackReach(actors[0]!, [spell], roll("spell-ray-attack"))).toEqual({ measured: false, ranges: [{ mode: "ranged", normal: 60, maximum: 60 }] });
  expect(attackReach(actors[0]!, [], roll("unarmed-strike-attack"))).toMatchObject({ ranges: [{ maximum: 5 }] });
  expect(attackReach(actors[0]!, [], roll("odd-attack"))).toEqual({ measured: false, ranges: [] });
});
