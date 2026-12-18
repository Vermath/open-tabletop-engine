import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { tokenInputPatch } from "./token-inspector-field.js";

const actorPanelSource = readFileSync(resolve(__dirname, "actor-panel.tsx"), "utf8");
const canvasSource = readFileSync(resolve(__dirname, "scene-canvas.tsx"), "utf8");
const boardTokenSource = readFileSync(resolve(__dirname, "board-token.tsx"), "utf8");
const stylesSource = readFileSync(resolve(__dirname, "styles.css"), "utf8");

describe("token transform controls", () => {
  it("edits rotation and elevation from the token inspector", () => {
    expect(actorPanelSource).toContain("tokenMeasurements.map(field => <TokenInspectorField");
    const token = { rotation: 45, elevation: 10 } as Token;
    expect(tokenInputPatch("rotation", "180", token)).toEqual({ rotation: 180 });
    expect(tokenInputPatch("elevation", "-15", token)).toEqual({ elevation: -15 });
    expect(tokenInputPatch("rotation", "45", token)).toBeUndefined();
    expect(tokenInputPatch("elevation", "10", token)).toBeUndefined();
    expect(() => tokenInputPatch("rotation", " ", token)).toThrow("number");
    expect(() => tokenInputPatch("elevation", "1000001", token)).toThrow("million feet");
  });

  it("rotates only the token artwork and renders non-zero elevation", () => {
    expect(boardTokenSource).toContain('className="token-visual" style={{ transform: `rotate(${props.rotation}deg)` }}');
    expect(canvasSource).toContain("rotation={token.rotation}");
    expect(boardTokenSource).toContain('className="token-elevation"');
    expect(canvasSource).toContain("elevation={token.elevation ?? 0}");
    expect(stylesSource).toContain(".token-visual {");
    expect(stylesSource).toContain(".token-elevation {");
  });
});
