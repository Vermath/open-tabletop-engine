import { movementRange, seedState, type Scene, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { initialMovementBudget, planningSeat } from "./movement-controls.js";
import { routeKeyframes } from "./movement-feedback.js";
import { MovementRangePaint, movementBands } from "./movement-range-paint.js";
import { tokenContextMenuActions } from "./token-context-menu.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, gridType: "square", gridSize: 50, width: 800, height: 600, walls: [], fog: [], lights: [] };
const actor = { ...state.actors[0]!, ownerUserId: "player" };
const token: Token = { ...state.tokens[0]!, x: 300, y: 300, width: 50, height: 50, ownerUserIds: [], actorId: actor.id, layer: "player" };
const seat = {
  boardCurrentUserId: "player", scene, actors: [actor], activeTokenLayer: "player" as const,
  canMoveToken: true, canResizeToken: false, canUpdateAnnotations: false,
  vision: { sceneId: scene.id, userId: "player", polygons: [], fogActive: false },
};

describe("movement controls", () => {
  it("plays the actual path at uniform speed, preserving the displayed footprint on resize", () => {
    const points = [{ x: 100, y: 25 }, { x: 175, y: 125 }, { x: 425, y: 125 }];
    const frames = routeKeyframes({ width: 500, height: 250 }, points, 8, 16);
    expect(frames).toEqual([
      { left: "16%", top: "2%", offset: 0 },
      { left: "31%", top: "42%", offset: 1 / 3 },
      { left: "81%", top: "42%", offset: 1 },
    ]);
  });

  it("requires the active layer, authority and the exact seat's projection", () => {
    expect(planningSeat(seat, token)).toBe("player");
    expect(planningSeat({ ...seat, actors: [] }, token)).toBeUndefined();
    expect(planningSeat({ ...seat, actors: [] }, { ...token, ownerUserIds: ["player"] })).toBe("player");
    for (const patch of [
      { readOnly: true }, { visionPreviewLabel: "Other seat" }, { canMoveToken: false }, { vision: undefined },
      { vision: { ...seat.vision, userId: "other" } }, { vision: { ...seat.vision, sceneId: "private" } },
      { activeTokenLayer: "gm" as const },
    ]) expect(planningSeat({ ...seat, ...patch }, token)).toBeUndefined();
    expect(planningSeat(seat, { ...token, hidden: true })).toBeUndefined();
    const manager = { ...seat, canUpdateAnnotations: true, vision: undefined };
    expect(planningSeat(manager, token)).toBe("manager");
    expect(planningSeat(manager, { ...token, locked: true })).toBeUndefined();
    expect(planningSeat({ ...manager, activeTokenLayer: "map" }, { ...token, layer: "map" })).toBeUndefined();
  });

  it("honors effective sheet speed, including zero, and uses pixels for gridless scenes", () => {
    expect(initialMovementBudget(scene, token)).toBe(30);
    expect(initialMovementBudget(scene, token, { ...actor, data: { speed: "25", effectiveSpeed: 0 } })).toBe(0);
    expect(initialMovementBudget(scene, token, { ...actor, data: { speed: { walk: 35 } } })).toBe(35);
    expect(initialMovementBudget({ ...scene, gridType: "gridless" }, token, actor)).toBe(300);
  });

  it("offers a plan action only when supplied and retains existing keyboard order", () => {
    const menu = { tokenName: "Scout", targeted: false, nextLayerLabel: "GM", canTarget: true, canChangeLayer: false,
      onShowInInspector: vi.fn(), onToggleTarget: vi.fn(), onMoveToNextLayer: vi.fn() };
    expect(tokenContextMenuActions(menu).map(({ id }) => id)).toEqual(["inspect", "target"]);
    const onPlanMove = vi.fn();
    const withPlan = tokenContextMenuActions({ ...menu, onPlanMove });
    expect(withPlan.map(({ id }) => id)).toEqual(["inspect", "target", "plan"]);
    withPlan.at(-1)!.run();
    expect(onPlanMove).toHaveBeenCalledOnce();
  });

  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric", "gridless"] as const)("groups %s cells in SVG bands and labels the via point", (gridType) => {
    const map = { ...scene, gridType };
    const budget = gridType === "gridless" ? 80 : 10;
    const settings = { budget, dash: true, via: [] };
    const range = movementRange(map, token, settings);
    const bands = movementBands(range, budget);
    expect(bands.walk).toMatch(/^M/);
    expect(bands.dash).toMatch(/^M/);
    expect((bands.walk + bands.dash).match(/Z/g)).toHaveLength(range.reachable.length);
    expect(bands.walk + bands.dash).not.toMatch(/NaN|Infinity/);
    const via = [range.reachable[0]!.center];
    const fromWaypoint = movementRange(map, token, { ...settings, via });
    const destination = fromWaypoint.reachable.find(({ center }) => center.x > via[0]!.x)!;
    const route = fromWaypoint.routeTo(destination.center);
    expect(route?.points).toContainEqual(via[0]);
    const html = renderToStaticMarkup(<MovementRangePaint scene={map} token={token} field={fromWaypoint}
      route={route} via={via} budget={budget} chosen />);
    expect(html).toContain("movement-endpoint");
    expect(html).toContain(">1</text>");
    expect(html).toContain('aria-hidden="true"');
  });
});
