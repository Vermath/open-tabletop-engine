import { MAX_SCENE_LIGHTS, seedState, type Scene, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { lampPreset, presets } from "./token-lamp-presets.js";
import { TokenSightEditor } from "./token-sight-editor.js";
import { previewTokenSight, sceneSightLayers, TokenSightPreview } from "./token-sight-preview.js";

function fixture() {
  const state = seedState();
  const scene: Scene = { ...state.scenes[0]!, width: 800, height: 600, gridSize: 50, walls: [], fog: [], lights: [], visibilityMode: "dynamic" };
  const actor = { ...state.actors[0]!, data: { senses: ["Darkvision 60 ft."] } };
  const eye: Token = { ...state.tokens[0]!, actorId: actor.id, x: 375, y: 275, width: 50, height: 50,
    visionEnabled: true, visionRadius: 200, visionCone: { angle: 90, facing: 0 } };
  const guard = { ...eye, actorId: undefined, visionEnabled: false, ownerUserIds: [] };
  const north = { ...guard, name: "Northern guard", id: "north", y: 175 };
  const east = { ...guard, name: "Eastern guard", id: "east", x: 475 };
  const tokens = [eye, north, east];
  const seen = (piece = eye) => previewTokenSight(scene, piece, tokens)?.seen.map((item) => item.id);
  return { actor, scene, eye, tokens, seen, north, east };
}

describe("sight controls", () => {
  it("keeps sentry cones and roof cover at midday and falls back to ordinary light rules at night", () => {
    const { scene, eye, tokens, seen } = fixture();
    expect(seen()).toEqual([]);
    scene.daylight = "day";
    expect(seen()).toEqual(["north"]);
    const html = renderToStaticMarkup(<TokenSightPreview scene={scene} token={eye} tokens={tokens} />);
    expect(html).toContain('data-daylight="day"');
    expect(html).not.toContain("Eastern guard");
    scene.foregroundTiles = [{ id: "hut", kind: "canopy", audience: "players", label: "Hut", x: 350, y: 150, width: 100, height: 90 }];
    expect(seen()).toEqual([]);
    scene.foregroundTiles[0]!.lifted = true;
    expect(seen()).toEqual(["north"]);
    scene.daylight = "night";
    expect(seen()).toEqual([]);
  });

  it("keeps the preview closed until requested and offers only applicable linked-sheet distances", () => {
    const { actor, scene, eye, tokens } = fixture();
    const save = vi.fn();
    const props = { actor, scene, token: eye, tokens, assets: [], canEdit: true, save };
    const html = renderToStaticMarkup(<TokenSightEditor {...props} />);
    expect(html).toContain("Use sheet · Darkvision 60 ft");
    expect(html).toContain("90° North");
    expect(html).toContain("Normal sight (ft)");
    expect(html).not.toContain("GM sentry preview");
    expect(html).not.toContain("Save sight");
    const readOnly = renderToStaticMarkup(<TokenSightEditor {...props} canEdit={false} />);
    expect(readOnly).toContain("<fieldset disabled");
    expect(readOnly).not.toContain("Use sheet");
    expect(renderToStaticMarkup(<TokenSightEditor {...props} actor={{ ...actor, id: "other" }} />)).not.toContain("Use sheet");
    const gridless = renderToStaticMarkup(<TokenSightEditor {...props} scene={{ ...scene, gridType: "gridless" }} />);
    expect(gridless).toContain("Normal sight (px)");
    expect(gridless).not.toContain("Use sheet");
    expect(save).not.toHaveBeenCalled();
  });

  it("renders one sentry's miniature map and the names it sees without borrowing party eyes or manually revealed zones", () => {
    const { scene, eye, tokens, east, seen } = fixture();
    scene.fog = [{ id: "all", mode: "reveal", hidden: false, x: 400, y: 300, radius: 500 }];
    Object.assign(east, { visionEnabled: true, senses: [{ type: "darkvision", range: 500 }] });
    expect(seen()).toEqual([]);
    eye.senses = [{ type: "darkvision", range: 200 }];
    expect(seen()).toEqual(["north"]);
    const html = renderToStaticMarkup(<TokenSightPreview scene={scene} token={eye} tokens={tokens} art="/asset" aim={() => {}} />);
    expect(html).toContain('aria-label="GM sentry preview"');
    expect(html).toContain('href="/asset"');
    expect(html).toContain("1 in sight");
    expect(html).toContain("Northern guard");
    expect(html).not.toContain("Eastern guard");
    expect(html).toContain('data-aim="true"');
    expect(html).toContain('class="vision-mask-layer"');
    expect(seen({ ...eye, visionCone: { angle: 60, facing: 90 } })).toEqual(["east"]);
    expect(eye.visionCone?.facing).toBe(0);
  });

  it("uses visible lamps, closed doors, hidden fog, roofs, layers and magical darkness from the live map", () => {
    const { scene, eye, seen, north } = fixture();
    eye.lamp = lampPreset(scene, presets[2]);
    expect(seen()).toEqual(["north"]);
    scene.walls = [{ id: "oak", kind: "door", blocksMovement: true, blocksVision: true, x1: 0, x2: 800, y1: 250, y2: 250 }];
    expect(seen()).toEqual([]);
    scene.walls[0]!.open = true;
    expect(seen()).toEqual(["north"]);
    scene.fog = [{ id: "hide", hidden: false, mode: "hide", x: 400, y: 200, radius: 25 }];
    expect(seen()).toEqual([]);
    scene.fog = [];
    scene.foregroundTiles = [{ id: "roof", x: 370, y: 170, width: 60, height: 60, kind: "roof", label: "North tower", audience: "players" }];
    expect(seen()).toEqual([]);
    scene.foregroundTiles[0]!.lifted = true;
    expect(seen()).toEqual(["north"]);
    north.layer = "gm";
    expect(seen()).toEqual([]);
    north.layer = "player";
    north.hidden = true;
    expect(seen()).toEqual([]);
    north.hidden = false;
    scene.lights = [{ id: "dark", kind: "darkness", magical: true, x: 400, y: 200, radius: 30, color: "#111111" }];
    eye.senses = [{ type: "darkvision", range: 120 }];
    expect(seen()).toEqual([]);
    eye.senses = [{ type: "truesight", range: 120 }];
    expect(seen()).toEqual(["north"]);
    eye.senses = [{ type: "blindsight", range: 120 }];
    expect(seen()).toEqual(["north", "east"]);
    eye.visionEnabled = false;
    expect(seen()).toEqual([]);
  });

  it("enforces the same lighting budget and rejects previews for a piece on another floor", () => {
    const { scene, eye, tokens, seen } = fixture();
    expect(seen({ ...eye, sceneId: "other" })).toBeUndefined();
    scene.lights = Array.from({ length: MAX_SCENE_LIGHTS + 1 }, (_, i) => ({ id: String(i), x: 200, y: 250, radius: 10, color: "#ffffff" }));
    expect(sceneSightLayers(scene, tokens)).toBeUndefined();
    expect(seen()).toBeUndefined();
  });
});
