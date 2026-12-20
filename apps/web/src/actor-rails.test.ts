import type { Actor, MapAsset, Token } from "@open-tabletop/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActorRailList, actorRailRow } from "./actor-rail-list.js";
import { actorForSelection, actorRoster, canExportCharacter, canReadActorSheet, rosterVitals } from "./actor-rails";

function actor(input: Partial<Actor> & Pick<Actor, "id" | "name">): Actor {
  const { id, name, ...rest } = input;
  return {
    id,
    campaignId: "camp_demo",
    systemId: "generic-fantasy",
    type: "character",
    name,
    data: {},
    permissions: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest
  };
}

function token(input: Partial<Token> & Pick<Token, "id" | "sceneId" | "name">): Token {
  const { id, sceneId, name, ...rest } = input;
  return {
    id,
    sceneId,
    name,
    x: 0,
    y: 0,
    width: 50,
    height: 50,
    rotation: 0,
    layer: "player",
    hidden: false,
    locked: false,
    visionEnabled: false,
    visionRadius: 0,
    disposition: "neutral",
    metadata: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest
  };
}

describe("actor rails", () => {
  it("requires a readable projection and actor access, including for explicitly shared sheets", () => {
    const hero = actor({ id: "knight", name: "Casey", ownerUserId: "owner", permissions: { ally: ["actor.readPrivate"] } });
    for (const canRead of [canReadActorSheet, canExportCharacter]) {
      expect(canRead(hero, "owner", ["actor.read"])).toBe(true);
      expect(canRead(hero, "ally", ["actor.read"])).toBe(true);
      expect(canRead(hero, "gm", ["actor.read", "actor.readPrivate"])).toBe(true);
      expect(canRead(hero, "ally", ["actor.readPrivate"])).toBe(false);
      expect(canRead(hero, "other", ["actor.read", "actor.updateOwned", "token.update"])).toBe(false);
      expect(canRead(hero, "owner")).toBe(false);
      const publicHero = { ...hero, redacted: true };
      expect(canRead(publicHero, "owner", ["actor.read", "actor.readPrivate"])).toBe(false);
    }
    const npc = { ...hero, type: "monster" as const };
    expect(canReadActorSheet(npc, "owner", ["actor.read"])).toBe(true);
    expect(canExportCharacter(npc, "owner", ["actor.read"])).toBe(false);
  });

  it("preserves explicit actor selection and fallbacks when no token is selected", () => {
    const actors = [
      actor({ id: "act_other_system", name: "Other System", systemId: "other-system" }),
      actor({ id: "act_active_system", name: "Active System" }),
      actor({ id: "act_off_board", name: "Off Board" })
    ];

    expect(actorForSelection(actors, "act_off_board", undefined, "generic-fantasy")?.id).toBe("act_off_board");
    expect(actorForSelection(actors, "", undefined, "generic-fantasy")?.id).toBe("act_active_system");
    expect(actorForSelection(actors, "act_missing", undefined, "generic-fantasy")?.id).toBe("act_active_system");
    expect(actorForSelection(actors, "", undefined, "missing-system")?.id).toBe("act_other_system");
  });

  it.each(["act_off_board", "", "act_missing"])("keeps an unlinked selected token actorless with actor selection %j", (selectedActorId) => {
    const actors = [
      actor({ id: "act_default", name: "Default" }),
      actor({ id: "act_off_board", name: "Off Board" })
    ];

    expect(actorForSelection(actors, selectedActorId, {}, "generic-fantasy")).toBeUndefined();
  });

  it.each(["act_off_board", "", "act_missing"])("keeps a selected token actorless when its linked actor is unavailable with actor selection %j", (selectedActorId) => {
    const actors = [
      actor({ id: "act_default", name: "Default" }),
      actor({ id: "act_off_board", name: "Off Board" })
    ];

    expect(actorForSelection(actors, selectedActorId, { actorId: "act_unavailable" }, "generic-fantasy")).toBeUndefined();
  });

  it("prefers the selected token's linked actor over an explicitly selected actor", () => {
    const actors = [
      actor({ id: "act_off_board", name: "Off Board" }),
      actor({ id: "act_on_board", name: "On Board" })
    ];

    expect(actorForSelection(actors, "act_off_board", { actorId: "act_on_board" }, "generic-fantasy")?.id).toBe("act_on_board");
  });

  it("shows only adversaries placed as board tokens in the selected scene", () => {
    const actors = [
      actor({ id: "act_goblin", name: "Scene Goblin", type: "monster" }),
      actor({ id: "act_bandit", name: "Scene Bandit", data: { role: "adversary" } }),
      actor({ id: "act_guard", name: "Hostile Guard" }),
      actor({ id: "act_orc", name: "Off-scene Orc", type: "monster" }),
      actor({ id: "act_skeleton", name: "Library Skeleton", type: "monster" }),
      actor({ id: "act_statue", name: "Map Statue", type: "monster" }),
      actor({ id: "act_ally", name: "Friendly Ally" })
    ];
    const tokens = [
      token({ id: "tok_goblin", sceneId: "scn_current", name: "Scene Goblin", actorId: "act_goblin", disposition: "hostile" }),
      token({ id: "tok_bandit", sceneId: "scn_current", name: "Scene Bandit", actorId: "act_bandit", layer: "gm" }),
      token({ id: "tok_guard", sceneId: "scn_current", name: "Hostile Guard", actorId: "act_guard", disposition: "hostile" }),
      token({ id: "tok_orc", sceneId: "scn_other", name: "Off-scene Orc", actorId: "act_orc", disposition: "hostile" }),
      token({ id: "tok_statue", sceneId: "scn_current", name: "Map Statue", actorId: "act_statue", layer: "map", disposition: "hostile" }),
      token({ id: "tok_ally", sceneId: "scn_current", name: "Friendly Ally", actorId: "act_ally", disposition: "friendly" })
    ];

    expect(actorRoster(actors, tokens, "scn_current", []).adversaryActors.map((item) => item.name)).toEqual(["Scene Goblin", "Scene Bandit", "Hostile Guard"]);
  });

  it("uses only current board tokens for the roster, and keeps off-scene enemies out of the party", () => {
    const heroes = [actor({ id: "hero", name: "Hero" }), actor({ id: "enemy", name: "Orc" })];
    const pieces = [
      token({ id: "other", actorId: "hero", sceneId: "elsewhere", name: "Old", imageAssetId: "old" }),
      token({ id: "stone", actorId: "hero", sceneId: "here", name: "Statue", layer: "map" }),
      token({ id: "current", actorId: "hero", sceneId: "here", name: "Hero", imageAssetId: "art" }),
      token({ id: "orc", actorId: "enemy", sceneId: "elsewhere", name: "Orc", disposition: "hostile" }),
    ];
    const roster = actorRoster(heroes, pieces, "here", []);
    expect(roster.placed.get("hero")?.imageAssetId).toBe("art");
    expect(roster.partyActors).toEqual([heroes[0]]);
    expect(roster.adversaryActors).toEqual([]);
  });

  it("limits health indicators to the owner, assigned controller or combat manager", () => {
    const hero = actor({ id: "hero", name: "Val", ownerUserId: "owner", data: { hp: { current: 4, max: 12 } } });
    const piece = token({ id: "piece", actorId: hero.id, name: "Val", sceneId: "here", ownerUserIds: ["controller"] });
    for (const user of ["owner", "controller"]) expect(rosterVitals(hero, piece, user, false)?.ratio).toBe(1 / 3);
    expect(rosterVitals(hero, piece, "viewer", false)).toBeUndefined();
    expect(rosterVitals(hero, piece, "gm", true)).toEqual({ current: 4, max: 12, ratio: 1 / 3 });
    expect(rosterVitals({ ...hero, data: {} }, piece, "gm", true)).toBeUndefined();
    expect(rosterVitals({ ...hero, data: { hp: { current: 4, max: 0 } } }, piece, "gm", true)).toBeUndefined();
  });

  it("keeps row inputs shallowly equal across movement while reflecting art, access and placement changes", () => {
    const hero = actor({ id: "hero", name: "Val", data: { hp: { current: 4, max: 12 } } });
    const piece = token({ id: "piece", actorId: hero.id, name: "Val", sceneId: "here", imageAssetId: "art", ownerUserIds: ["controller"] });
    const art: MapAsset = {
      id: "art", campaignId: hero.campaignId, name: "Portrait", mimeType: "image/png", url: "blob:hero",
      sizeBytes: 512, createdAt: hero.createdAt, updatedAt: hero.updatedAt
    };
    const row = (tokens: Token[], assets = [art], allowPlacement = true) =>
      actorRailRow(hero, actorRoster([hero], tokens, "here", assets), "controller", false, allowPlacement);
    const initial = row([piece]);
    const moved = row([{ ...piece, x: 140, y: 280, rotation: 90, updatedAt: "new revision" }]);
    for (const key of Object.keys(initial) as Array<keyof typeof initial>) expect(moved[key]).toBe(initial[key]);
    expect(initial).toMatchObject({ health: 1 / 3, vitals: "4 of 12 HP", assetId: "art", src: "blob:hero", draggable: false });
    expect(row([{ ...piece, ownerUserIds: [] }])).toMatchObject({ health: undefined, vitals: undefined });
    expect(row([piece], [])).toMatchObject({ assetId: undefined, src: undefined });
    expect(row([]).draggable).toBe(true);
    expect(row([], [], false).draggable).toBe(false);
  });

  it("retains the active row, drop target, placement affordance and empty rail action", () => {
    const hero = actor({ id: "hero", name: "Val", data: { hp: { current: 4, max: 12 } } });
    const props = {
      roster: actorRoster([hero], [], "here", []), selectedId: hero.id, turnActorId: hero.id,
      viewerId: "gm", manageCombat: true, allowPlacement: true, selectActor: vi.fn(),
      inventory: {
        handleRailItemDragOver: vi.fn(), handleRailItemDragLeave: vi.fn(), giveDroppedItemToActor: vi.fn(),
        partyDropTargetActorId: hero.id
      }
    };
    const markup = renderToStaticMarkup(createElement(ActorRailList, props, "No party yet"));
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-description="Current turn · 4 of 12 HP · Drag to place on the map"');
    expect(markup).toContain('class="party-row selected drop-target"');
    expect(markup).not.toContain("No party yet");
    expect(renderToStaticMarkup(createElement(ActorRailList, { ...props, adversaries: true }, "No foes yet"))).toContain("No foes yet");
  });

  it("shows no adversaries when there is no selected scene", () => {
    const actors = [actor({ id: "act_goblin", name: "Scene Goblin", type: "monster" })];
    const tokens = [token({ id: "tok_goblin", sceneId: "scn_current", name: "Scene Goblin", actorId: "act_goblin", disposition: "hostile" })];

    expect(actorRoster(actors, tokens, undefined, []).adversaryActors).toEqual([]);
  });
});
