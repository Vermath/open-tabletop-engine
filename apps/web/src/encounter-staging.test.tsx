import {
  encounterRoster, gridCellAt, gridCellCenter, sceneGridTypes, seedState, tokenCenter,
  type Actor, type Encounter, type Scene, type Token,
} from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EncounterFormation } from "./encounter-formation.js";
import { defaultFormation, planEncounterStaging, prepareEncounterCombatants } from "./encounter-staging.js";

const seed = seedState();
const scene: Scene = { ...seed.scenes[0]!, walls: [] };
const monster: Actor = { ...seed.actors[0]!, type: "monster", id: "monster", data: { monster: { threatId: "guard" } } };
const token: Token = {
  ...seed.tokens[0]!, id: "guard-1", layer: "gm", disposition: "hostile", name: "Guard 1", actorId: monster.id,
  sceneId: scene.id, x: 600, y: 400, width: 50, height: 50,
};
const saved: Encounter = {
  campaignId: scene.campaignId, id: "patrol", systemId: monster.systemId, name: "Palace Guard", summary: "",
  createdAt: scene.createdAt, updatedAt: scene.updatedAt, threats: [{ id: "guard", count: 5 }], tokenIds: [token.id],
};
const names = new Map([["guard", "Guard"]]);

describe("encounter formations", () => {
  it.each(sceneGridTypes)("fits clear, non-overlapping footprints on a shifted %s map", (gridType) => {
    const map = {
      ...scene, gridType, gridSize: 42.5, gridOrigin: { x: -9, y: 7.5 },
      walls: [{ id: "stop", x1: 540, x2: 540, y1: 0, y2: 800, kind: "wall" as const, blocksVision: true, blocksMovement: true }],
    };
    const plan = planEncounterStaging(map, saved, [token], [monster], names, defaultFormation);
    expect(plan.problem).toBeUndefined();
    expect(plan.placed).toEqual([token]);
    expect(plan.input.placements.map(({ name }) => name)).toEqual(["Guard 2", "Guard 3", "Guard 4", "Guard 5"]);
    const occupied = [{ x: token.x, y: token.y, width: token.width, height: token.height }];
    for (const slot of plan.input.placements) {
      const { x, y, width, height } = slot;
      expect(x >= 0 && y >= 0 && x + width <= map.width && y + height <= map.height).toBe(true);
      expect(x >= 540 || x + width <= 540).toBe(true);
      for (const other of occupied) {
        expect(x + width <= other.x || other.x + other.width <= x || y + height <= other.y || other.y + other.height <= y).toBe(true);
      }
      if (gridType !== "gridless") {
        const point = tokenCenter(slot);
        const snapped = gridCellCenter(map, gridCellAt(map, point));
        expect(point.x).toBeCloseTo(snapped.x);
        expect(point.y).toBeCloseTo(snapped.y);
      }
      occupied.push(slot);
    }
  });

  it("slides an entire row or column into the chosen region and keeps new GM-only tokens hidden", () => {
    for (const shape of ["rank", "column"] as const) {
      const formation = { shape, layer: "gm" as const, anchor: { x: 5 / 6, y: 0.5 } };
      const plan = planEncounterStaging(scene, saved, [], [], names, formation);
      expect(plan.input.placements).toHaveLength(5);
      const axis = shape === "rank" ? "y" : "x";
      expect(new Set(plan.input.placements.map((slot) => slot[axis])).size).toBe(1);
      expect(plan.input.placements.every((slot) => slot.layer === "gm" && slot.x >= 840)).toBe(true);
      const html = renderToStaticMarkup(<EncounterFormation scene={scene} tokens={[]} plan={plan}
        formation={formation} change={vi.fn()} disabled={false} />);
      expect(html).toContain("New tokens stay hidden");
      expect(html).toContain("Formation center");
      expect(html).toContain("5 new");
      expect(html).not.toContain("NaN");
    }
  });

  it("omits partial batches, leaves map art clear and caps placement without expanding an oversized roster", () => {
    const map = { ...scene, width: 100, height: 100, gridType: "gridless" as const };
    const blocked = planEncounterStaging(map, saved, [], [], names, defaultFormation);
    expect(blocked.input.placements).toEqual([]);
    expect(blocked.problem).toContain("4 clear spots");
    const small = { ...saved, threats: [{ id: "guard", count: 4 }] };
    const layer = { ...token, layer: "map" as const, x: 0, y: 0, width: 100, height: 100 };
    expect(planEncounterStaging(map, small, [layer], [], names, defaultFormation).input.placements).toHaveLength(4);
    const big = { ...saved, threats: [{ id: "guard", count: 99 }, { id: "ogre", count: 99 }] };
    const over = planEncounterStaging(scene, big, [], [], new Map([...names, ["ogre", "Ogre"]]), defaultFormation);
    expect(over.problem).toContain("100 missing");
    expect(over.input.placements).toEqual([]);
  });

  it("uses only linked hostile instances in the correct system, campaign and scene", () => {
    const other = { ...monster, id: "foreign", campaignId: "other" };
    const character = { ...monster, id: "character", type: "character" as const };
    const tokens: Token[] = [
      token, token, { ...token, id: "scenery", layer: "map" }, { ...token, id: "visitor", disposition: "friendly" },
      { ...token, id: "elsewhere", sceneId: "other" }, { ...token, id: "pc", actorId: character.id },
      { ...token, id: "foreign", actorId: other.id },
    ];
    const encounter = { ...saved, tokenIds: tokens.map((row) => row.id) };
    const roster = encounterRoster(scene, encounter, [...tokens, { ...token, id: "unlinked" }], [monster, other, character]);
    expect(roster.placed).toEqual([token]);
    expect(roster.missing).toEqual([{ id: "guard", count: 4 }]);
    expect(roster.excluded).toBe(4);
    const wrong = planEncounterStaging(scene, { ...saved, systemId: "generic-fantasy" }, [], [], names, defaultFormation);
    expect(wrong.problem).toContain("D&D SRD");
  });

  it("launches a fully staged roster with no writes and keeps uncertain retries bound to their reviewed payload", async () => {
    const place = vi.fn();
    const staged = { ...saved, threats: [{ id: "guard", count: 1 }] };
    const plan = planEncounterStaging(scene, staged, [token], [monster], names, defaultFormation);
    expect(await prepareEncounterCombatants(plan, place, () => true)).toEqual([token]);
    expect(place).not.toHaveBeenCalled();
    const first = planEncounterStaging(scene, staged, [], [], names, defaultFormation);
    const retry = planEncounterStaging(scene, staged, [token], [monster], names, { ...defaultFormation, layer: "gm" }, first.input);
    expect(retry.recovering).toBe(true);
    expect(retry.input).toBe(first.input);
    await expect(prepareEncounterCombatants(retry, place, () => true)).rejects.toThrow("Recover");
    expect(place).not.toHaveBeenCalled();
  });
});
