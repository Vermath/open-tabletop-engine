import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { lamp } from "./map-geometry/edit.js";
import { seedState, type Token } from "@open-tabletop/core";
import { applySightPatch, sheetSightRanges, sightDraft, sightPatch, tokenBrightVisionPatch, tokenDimVisionPatch } from "./token-sight.js";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");
const sceneCanvasSource = readUiSource(resolve(__dirname, "scene-canvas.tsx"), "utf8").replace(/\r\n/g, "\n");
const boardLayersSource = readUiSource(resolve(__dirname, "board-layers.tsx"), "utf8").replace(/\r\n/g, "\n");

describe("token vision editing", () => {
  it("parses valid dim radii without sending invalid or half-entered values", () => {
    expect(tokenDimVisionPatch("60")).toEqual({ visionRadius: 60, dimVisionRadius: 60 });
    expect(tokenDimVisionPatch("0")).toEqual({ visionRadius: 0, dimVisionRadius: null });
    expect(tokenDimVisionPatch("")).toEqual({ visionRadius: 0, dimVisionRadius: null });
    expect(tokenDimVisionPatch("-1")).toBeUndefined();
    expect(tokenDimVisionPatch("not-a-number")).toBeUndefined();
  });

  it("uses zero or an empty bright radius to disable bright vision", () => {
    expect(tokenBrightVisionPatch("30")).toEqual({ brightVisionRadius: 30 });
    expect(tokenBrightVisionPatch("0")).toEqual({ brightVisionRadius: null });
    expect(tokenBrightVisionPatch("")).toEqual({ brightVisionRadius: null });
    expect(tokenBrightVisionPatch("-1")).toBeUndefined();
    expect(tokenBrightVisionPatch("not-a-number")).toBeUndefined();
  });

  it("prepares one patch from a draft without modifying the token, including changes to two radii, direction and senses", () => {
    const token = { ...seedState().tokens[0]!, visionRadius: 250, visionEnabled: true };
    const draft = sightDraft(token, 10);
    expect(draft).toEqual({ normal: "25", bright: "0", enabled: true, angle: 360, facing: 0, senses: {} });
    expect(sightPatch(token, draft, 10)).toEqual({ patch: {} });
    draft.normal = "60";
    draft.bright = "20";
    draft.angle = 90;
    draft.facing = 180;
    draft.senses.darkvision = "120";
    expect(token).toMatchObject({ visionRadius: 250 });
    expect(token.senses).toBeUndefined();
    const patch = { visionRadius: 600, dimVisionRadius: 600, brightVisionRadius: 200, visionCone: { angle: 90, facing: 180 },
      senses: [{ type: "darkvision" as const, range: 1200 }] };
    expect(sightPatch(token, draft, 10)).toEqual({ patch });
    const saved = applySightPatch(token, patch);
    expect(sightDraft(saved, 10)).toEqual(draft);
    expect(sightPatch(saved, { ...draft, angle: 360, bright: "", senses: {} }, 10))
      .toEqual({ patch: { visionCone: null, brightVisionRadius: null, senses: [] } });
    const cleared = applySightPatch(saved, { visionCone: null, expectedUpdatedAt: "stale" });
    expect(cleared.visionCone).toBeUndefined();
    expect(cleared).not.toHaveProperty("expectedUpdatedAt");
  });

  it("avoids rewriting high precision radii and the legacy ordinary sense unless its range changes", () => {
    const token: Token = { ...seedState().tokens[0]!, visionRadius: 79, dimVisionRadius: 200.37,
      senses: [{ type: "darkvision", range: 98.12345678 }, { type: "normal", range: 305 }] };
    const draft = sightDraft(token, 7);
    expect(draft.normal).toBe("43.5714");
    expect(sightPatch(token, { ...draft, angle: 60 }, 7)).toEqual({ patch: { visionCone: { angle: 60, facing: 0 } } });
    expect(sightPatch(token, { ...draft, normal: "40" }, 7)).toEqual({ patch: {
      dimVisionRadius: 280, visionRadius: 280, senses: [{ type: "darkvision", range: 98.12345678 }],
    } });
    for (const change of [{ angle: 5 }, { normal: "-1" }, { bright: "90" }, { normal: "NaN" },
      { senses: { blindsight: "" } }, { senses: { tremorsense: "999999" } }]) {
      expect(sightPatch(token, { ...draft, ...change }, 7)).toHaveProperty("error");
    }
  });

  it("suggests only supported distances in feet from the linked character or monster sheet", () => {
    const actor = seedState().actors[0]!;
    const read = (data: Record<string, unknown>) => sheetSightRanges({ ...actor, data });
    expect(read({ senses: ["Darkvision 60 ft.", "Blindsight 10 feet", "Passive Perception 15"],
      monster: { statBlock: { senses: ["Darkvision 120 ft., Tremorsense 45 ft."] } } }))
      .toEqual({ darkvision: "120", blindsight: "10", tremorsense: "45" });
    expect(read({ senses: { truesight: 15, blindsight: { range: 20, units: "ft" }, darkvision: { range: 50, units: "m" } } }))
      .toEqual({ truesight: "15", blindsight: "20" });
    expect(read({ senses: ["Darkvision 10 m", "tremorsense", "sight 30 feet", "Blindsight 20"],
      traits: ["Truesight 120 ft."] })).toEqual({});
  });

  it("wires portal controls, typed darkness masks, and player-vision preview affordances", () => {
    expect(appSource).toContain("onCyclePlayerVisionPreview={playerPreview.show}");
    expect(appSource).toContain("onTogglePortal={toggleScenePortal}");
    expect(lamp({ gridSize: 50, gridType: "square", width: 800, height: 600 }, { x: 100, y: 200 }, "darkness"))
      .toMatchObject({ x: 100, y: 200, radius: 150, kind: "darkness", magical: true });
    expect(boardLayersSource).toContain('onDoubleClick={(event) => {');
    expect(boardLayersSource).toContain('if ((wall.kind === "door" && !wall.locked) || wall.kind === "window") props.handlers.togglePortal(wall.id);');
    expect(sceneCanvasSource).toContain("if (wall) void props.onTogglePortal(wall, toggleLock);");
    expect(boardLayersSource).toContain('className="darkness-layer"');
    expect(sceneCanvasSource).toContain("<BoardDarknessLayer");
    expect(sceneCanvasSource).toContain("Player vision: {props.visionPreviewLabel}");
    expect(appSource).toContain('playerPreview.open && <DeferredPanel label="player preview"><PlayerPreviewPanel preview={playerPreview}');
  });
});
