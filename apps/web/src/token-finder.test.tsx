import { seedState, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { movementSteps } from "./movement-controls.js";
import { boardArrowDelta } from "./scene-canvas.js";
import { compactTargets, findableTokens, finderZoom, raiseStackedPiece } from "./token-finder.js";
import TokenPicker from "./token-picker.js";

const state = seedState();
const scene = { ...state.scenes[0]!, width: 800, height: 600, gridSize: 50 };
const token: Token = { ...state.tokens[0]!, id: "me", name: "Scout", sceneId: scene.id, x: 200, y: 150, width: 50, height: 50,
  ownerUserIds: ["me"], actorId: undefined, hidden: false, locked: false, layer: "player" };
const other = { ...token, id: "other", name: "Archer", ownerUserIds: [] };
const locked = { ...token, id: "locked", name: "Sentry", locked: true };
const seat = {
  boardCurrentUserId: "me", scene, actors: [], activeTokenLayer: "player" as const,
  canMoveToken: true, canResizeToken: false, canUpdateAnnotations: false,
  vision: { sceneId: scene.id, userId: "me", polygons: [], fogActive: false },
};

describe("finding and moving small tokens", () => {
  it("offers help for distant or stacked pieces and never zooms out", () => {
    expect(compactTargets([token], 1, scene.gridSize)).toBe(false);
    expect(compactTargets([token], 2, scene.gridSize)).toBe(true);
    expect(compactTargets([token, other], 1, scene.gridSize)).toBe(true);
    expect(finderZoom(scene, token, 2, 1)).toBe(2.5);
    expect(finderZoom(scene, token, .3, 4)).toBe(4);
  });

  it("raises only the same stack without changing visibility, layers, other tabs or finder order", () => {
    const under = { ...token, id: "map", layer: "map" as const };
    const hidden = { ...token, id: "hidden", hidden: true };
    const apart = { ...token, id: "apart", x: token.x + 10 };
    const tokens = [under, token, apart, other, hidden, locked];
    expect(raiseStackedPiece(tokens, token)).toEqual([under, other, apart, locked, hidden, token]);
    expect(tokens).toEqual([under, token, apart, other, hidden, locked]);
    for (const unaltered of [undefined, under, hidden, apart, locked]) expect(raiseStackedPiece(tokens, unaltered)).toBe(tokens);
  });

  it("uses the current seat's projected visible pieces, including a newer vision-only refresh", () => {
    const tokens = [token, other, locked, { ...token, hidden: true, id: "hidden" }, { ...token, sceneId: "elsewhere" },
      { ...token, layer: "gm" as const }, { ...token, layer: "map" as const }];
    expect(findableTokens(seat, tokens)).toEqual([token, other, locked]);
    expect(findableTokens({ ...seat, vision: { ...seat.vision, visibleTokens: [token] } }, tokens)).toEqual([token]);
    for (const patch of [
      { readOnly: true }, { visionPreviewLabel: "Player" }, { vision: undefined },
      { vision: { ...seat.vision, userId: "gm" } }, { vision: { ...seat.vision, sceneId: "private" } },
      { vision: { ...seat.vision, visibleTokens: [] } },
    ]) expect(findableTokens({ ...seat, ...patch }, tokens)).toEqual([]);
    const gm = { ...seat, canResizeToken: true, vision: undefined };
    expect(findableTokens(gm, tokens)).toHaveLength(4);
    expect(findableTokens({ ...gm, readOnly: true }, tokens)).toEqual([]);
  });

  it("sorts a player's pieces first but only offers a plan for an unlocked, owned token", () => {
    const html = renderToStaticMarkup(<TokenPicker seat={seat} tokens={[other, locked, token]} selectedId={other.id}
      onChoose={vi.fn()} close={vi.fn()} />);
    expect(html.indexOf("Scout")).toBeLessThan(html.indexOf("Archer"));
    expect(html).toContain('aria-label="Plan move for Scout"');
    expect(html).toContain("Locked");
    expect(html).not.toMatch(/Plan move for (Sentry|Archer)/);
  });

  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric", "gridless"] as const)(
    "exposes every distinct %s screen direction and tracks the keyboard grid", (gridType) => {
      const board = { ...scene, gridType };
      const steps = movementSteps(board, boardArrowDelta);
      expect(steps.length).toBe(gridType.startsWith("hex") ? 6 : 4);
      expect(new Set(steps.map(({ direction }) => direction)).size).toBe(steps.length);
      for (const { key, delta } of steps) {
        expect(delta).toEqual(boardArrowDelta(key, board, gridType === "gridless"));
        if (gridType === "gridless") expect(Math.hypot(delta.x, delta.y)).toBe(1);
      }
    });
});
