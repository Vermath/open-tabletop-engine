import { seedState, type SceneForegroundTile, type Token, type VisionPolygon } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { creatureSight } from "./creature-sight.js";
import { MemoryStateStore } from "./store.js";

function eyes() {
  const store = new MemoryStateStore(seedState());
  const scene = store.state.scenes[0]!;
  scene.walls = [];
  scene.visibilityMode = "dynamic";
  const observer: Token = {
    ...store.state.tokens[0]!, x: 100, y: 100, visionEnabled: true, visionRadius: 300,
    dimVisionRadius: undefined, brightVisionRadius: undefined, senses: [], visionCone: undefined,
  };
  const target: Token = { ...observer, id: "subject", x: 220, actorId: "other" };
  const who = store.state.actors.find(actor => actor.id === observer.actorId)!;
  who.data = {};
  const other = { ...who, id: "other", data: {} as Record<string, unknown> };
  store.state.actors.push(other);
  const light: VisionPolygon = { id: "torch", source: "light", sourceId: "torch",
    points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }, { x: 0, y: 500 }] };
  const read = (polygons: VisionPolygon[] = [], covered: SceneForegroundTile[] = []) =>
    creatureSight(store, () => ({ map: scene, fogActive: false, polygons, covered }));
  return { scene, observer, target, who, other, light, read };
}

describe("per-creature sight", () => {
  it("keeps different eyes on one seat separate and samples the provided position along a route", () => {
    const { scene, observer, target, read, light } = eyes();
    const sight = read([light]);
    expect(sight(scene, observer, target)).toEqual({ visible: true, senses: ["normal"] });
    expect(sight(scene, observer, { ...target, x: 600 }).visible).toBe(false);
    expect(sight(scene, observer, { ...target, sceneId: "elsewhere" }).visible).toBe(false);
    const turned = { ...observer, visionCone: { angle: 60, facing: 270 } };
    expect(sight(scene, turned, target).visible).toBe(false);
    expect(sight(scene, turned, { x: 45, y: 125 }).visible).toBe(true);
    expect(sight(scene, { ...observer, visionEnabled: false }, target).visible).toBe(false);
  });

  it("requires the applicable sense for darkness, blindness and invisibility, even on an open map", () => {
    const { scene, observer, target, who, other, light, read } = eyes();
    const sight = read();
    expect(sight(scene, observer, target).visible).toBe(false);
    const keen: Token = { ...observer, senses: [
      { type: "truesight", range: 200 }, { type: "darkvision", range: 200 },
      { type: "blindsight", range: 200 }, { type: "tremorsense", range: 200 },
    ] };
    expect(sight(scene, keen, target).senses.sort()).toEqual(["blindsight", "darkvision", "truesight"]);
    const magic = read([{ ...light, lightingEffect: "darkness", magical: true }]);
    expect(magic(scene, keen, target).senses.sort()).toEqual(["blindsight", "truesight"]);
    const vibrations: Token = { ...observer, senses: [{ type: "tremorsense", range: 200 }] };
    expect(sight(scene, vibrations, target).visible).toBe(false);
    scene.visibilityMode = undefined;
    expect(sight(scene, observer, target).visible).toBe(true);
    other.data.conditions = ["invisible"];
    expect(sight(scene, observer, target).visible).toBe(false);
    expect(sight(scene, keen, target).senses.sort()).toEqual(["blindsight", "truesight"]);
    who.data.conditions = ["blinded"];
    expect(sight(scene, keen, target)).toEqual({ visible: true, senses: ["blindsight"] });
    expect(sight(scene, vibrations, target).visible).toBe(false);
  });

  it("does not treat revealed art, a closed roof or a hidden patch of fog as live sight", () => {
    const { scene, observer, target, light, read } = eyes();
    const blocked = read([light, { ...light, source: "fog", mode: "hide" }]);
    expect(blocked(scene, observer, target).visible).toBe(false);
    const roof = read([light], [{ id: "roof", label: "Inn", audience: "players", kind: "roof", x: 200, y: 100, width: 100, height: 100 }]);
    expect(roof(scene, observer, target).visible).toBe(false);
    expect(read([{ ...light, source: "fog", mode: "reveal" }])(scene, observer, target).visible).toBe(false);
  });
});
