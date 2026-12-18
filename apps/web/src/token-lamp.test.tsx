import { computeLampPolygons, isTokenLamp, MAX_LAMP_RADIUS, seedState, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BoardLightingLayer } from "./board-layers.js";
import { hasLampMotion } from "./scene-motion.js";
import { tokenContextMenuActions } from "./token-context-menu.js";
import { lampAccess } from "./token-lamp-access.js";
import TokenLampDialog from "./token-lamp-dialog.js";
import { compassBearing, compassLabel, lampPreset, lampUnits, presets } from "./token-lamp-presets.js";

const state = seedState();
const scene = { ...state.scenes[0]!, gridSize: 50, walls: [] };
const torch = lampPreset(scene, presets[0]);
const beam = lampPreset(scene, presets[2]);
const token: Token = { ...state.tokens[0]!, name: "Scout", x: 100, y: 200, width: 50, height: 50, lamp: beam };
const noop = () => {};
const controls = { onOpenLamp: noop, canEditLamp: false };

describe("carried light controls", () => {
  it("uses five feet per grid unit and a bounded pixel fallback without a grid", () => {
    expect(torch).toMatchObject({ brightRadius: 200, dimRadius: 400, angle: 360, lit: true, animation: "flicker" });
    expect(lampUnits({ gridType: "gridless", gridSize: 32 })).toEqual({ label: "px", pixels: 1 });
    expect(lampPreset({ gridType: "gridless", gridSize: 32 }, presets[1])).toMatchObject({ brightRadius: 300, dimRadius: 600 });
    for (const preset of presets) {
      const huge = lampPreset({ ...scene, gridSize: 3000 }, preset);
      expect(isTokenLamp(huge)).toBe(true);
      expect(huge.dimRadius).toBeLessThanOrEqual(MAX_LAMP_RADIUS);
    }
    expect(lampPreset(scene, presets[2], { ...torch, lit: false, ownerControl: false, facing: 92 }))
      .toMatchObject({ lit: false, ownerControl: false, angle: 45, facing: 92 });
  });

  it("turns clockwise from north and handles all four compass quadrants", () => {
    expect([compassBearing(0, -1), compassBearing(1, 0), compassBearing(0, 1), compassBearing(-1, 0)]).toEqual([0, 90, 180, 270]);
    expect(compassBearing(-5, -5)).toBe(315);
    expect(compassLabel(359)).toBe("North");
    expect(compassLabel(226)).toBe("Southwest");
  });

  it("checks direct and actor control, locks, hidden state and delegation before showing an owner control", () => {
    const actor = { id: "actor", ownerUserId: "owner" };
    const owned = { ...token, ownerUserIds: ["owner"] };
    expect(lampAccess(controls, owned, "owner", [])).toBe("owner");
    expect(lampAccess(controls, { ...token, actorId: actor.id }, "owner", [actor])).toBe("owner");
    expect(lampAccess(controls, owned, "other", [])).toBeUndefined();
    expect(lampAccess({}, owned, "owner", [])).toBeUndefined();
    for (const patch of [{ locked: true }, { hidden: true }, { layer: "map" as const }, { layer: "gm" as const },
      { lamp: undefined }, { lamp: { ...beam, ownerControl: false } }]) {
      const test = { ...owned, ...patch };
      expect(lampAccess(controls, test, "owner", [])).toBeUndefined();
      expect(lampAccess({ ...controls, canEditLamp: true }, test, "gm", [])).toBe("editor");
    }
  });

  it("leaves unrelated token menus untouched and routes the switch and editor separately", () => {
    const menu = { tokenName: "Scout", targeted: false, nextLayerLabel: "GM", canTarget: false, canChangeLayer: false,
      onShowInInspector: noop, onToggleTarget: noop, onMoveToNextLayer: noop };
    expect(tokenContextMenuActions(menu).map((action) => action.id)).toEqual(["inspect"]);
    const switchLight = vi.fn(), open = vi.fn();
    const actions = tokenContextMenuActions({ ...menu, onOpenLamp: open, onSwitchLamp: switchLight, lampLit: true });
    expect(actions.map((action) => action.label)).toEqual(["Show in inspector", "Turn light off", "Carried light"]);
    actions[1]!.run();
    expect(switchLight).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    actions[2]!.run();
    expect(open).toHaveBeenCalledOnce();
  });

  it("keeps beam aim available to an owner, limits editing, and blocks stale saves", () => {
    const render = (manager: boolean, stale = false) => renderToStaticMarkup(
      <TokenLampDialog scene={scene} token={token} manager={manager} stale={stale} onClose={noop} onReload={noop} onSave={async () => {}} />,
    );
    expect(render(true)).toContain("Light presets");
    expect(render(true)).toContain("Remove light");
    const owner = render(false);
    expect(owner).toContain('aria-label="Aim beam"');
    expect(owner).not.toContain("Light presets");
    expect(owner).not.toContain("Remove light");
    const stale = render(false, true);
    expect(stale).toContain("Reload light");
    expect(stale).toMatch(/type="submit" disabled/);
  });

  it("renders an admitted origin in the exact server polygon with a steady fallback for paused motion", () => {
    const polygons = computeLampPolygons(scene, { ...token, lamp: torch });
    expect(hasLampMotion(polygons)).toBe(true);
    expect(hasLampMotion(computeLampPolygons(scene, token))).toBe(false);
    expect(hasLampMotion([])).toBe(false);
    const render = (animateLamps: boolean) => renderToStaticMarkup(
      <BoardLightingLayer width={scene.width} height={scene.height} polygons={polygons} animateLamps={animateLamps} />,
    );
    const still = render(false), moving = render(true);
    expect(still).toContain('cx="125" cy="225"');
    expect(still).toContain('data-carried-light="none"');
    expect(moving).toContain('data-carried-light="flicker"');
    expect(moving.replaceAll("flicker", "none")).toEqual(still);
    expect(moving).not.toContain(token.id);
  });
});
