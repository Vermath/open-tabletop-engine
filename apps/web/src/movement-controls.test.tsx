import { followerRanges, followerRoutes, movementRange, seedState, type Scene, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { initialMovementBudget, planningSeat, planningSelection } from "./movement-controls.js";
import { AddFollower, PartyChoices, followerProblem, reactionSteps, reviewedChanges } from "./movement-party.js";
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

  it("marks the exact step that leaves an opponent and sends only the checked avoidance choice", () => {
    const mover = { ...token, disposition: "friendly" as const };
    const foe = { ...token, x: 400, y: 250, id: "foe", disposition: "hostile" as const };
    const settings = { budget: 30, dash: false, via: [] };
    const field = movementRange(scene, mover, settings);
    const route = field.routeTo({ x: 575, y: 325 })!;
    const warnings = reactionSteps(scene, [{ token: mover, ...route, reactions: [foe] }]);
    expect(warnings).toMatchObject([{ index: 4, from: { x: 475, y: 325 }, to: { x: 525, y: 325 } }]);
    const html = renderToStaticMarkup(<MovementRangePaint scene={scene} token={mover} field={field} route={route}
      warnings={warnings} via={[]} budget={30} chosen />);
    expect(html).toContain('class="movement-exit"');
    expect(html).not.toContain("foe");
    const avoid = { ...settings, avoidReactions: true };
    const path = movementRange(scene, mover, avoid, undefined, [foe]).routeTo({ x: 575, y: 325 })!;
    const plan = reviewedChanges(scene.updatedAt, [{ token: mover, ...path, reactions: [] }], "formation", avoid)[0]!.review!.movementPlan;
    expect(plan).toMatchObject({ avoidReactions: true, cost: 29.14 });
    expect(plan).not.toHaveProperty("reviewedReactions");
  });

  it("keeps marching order explicit and rejects missing, hidden or locked group members", () => {
    const ally = { ...token, id: "ally", name: "Scout", y: 350 };
    const all = new Map([token, ally].map((piece) => [piece.id, piece]));
    const order = [...all.keys()];
    expect(planningSelection(seat, order, all)).toEqual(order);
    expect(planningSelection(seat, order.concat("gone"), all)).toBeUndefined();
    expect(planningSelection({ ...seat, vision: { ...seat.vision, visibleTokens: [token] } }, order, all)).toBeUndefined();
    for (const change of [{ locked: true }, { hidden: true }, { actorId: "other" }]) {
      all.set(ally.id, { ...ally, ...change });
      expect(planningSelection(seat, order, all)).toBeUndefined();
    }
  });

  it("labels the matching landing and cost for a companion and constructs a single reviewed command", () => {
    const ally = { ...token, id: "ally", name: "Scout", y: 350 };
    const members = [token, ally];
    const order = members.map((piece) => piece.id);
    const settings = { budget: 20, dash: false, via: [] };
    const field = movementRange(scene, token, settings);
    const route = field.routeTo({ x: 425, y: 325 })!;
    const followers = followerRoutes(scene, token, route, "single-file", followerRanges(scene, [ally], 20, false));
    const html = renderToStaticMarkup(<>
      <AddFollower eligible={members} order={[token.id]} setOrder={vi.fn()} busy={false} />
      <PartyChoices eligible={members} order={order} setOrder={vi.fn()} busy={false} unit="ft" mode="single-file" setMode={vi.fn()}
        members={members} followers={followers} />
      <MovementRangePaint scene={scene} token={token} field={field} route={route} via={[]} budget={settings.budget} chosen followers={followers} />
    </>);
    for (const content of ["Add a follower", "Keep shape", "Single file", "7.07 ft", "Lead with Scout", "Remove Scout from group", "movement-follower"]) {
      expect(html).toContain(content);
    }
    expect(html.match(/movement-group-end/g)).toHaveLength(2);
    expect(followerProblem(followers)).toBe("");
    expect(followerProblem([{ token: ally, issue: "unavailable" }])).toContain("Scout has no visible route");
    const first = followers[0]!.route!;
    const changes = reviewedChanges(scene.updatedAt, [{ token, ...route, reactions: [] },
      { token: ally, ...first, reactions: [{ ...token, id: "opponent" }] }], "single-file", settings);
    expect(changes).toMatchObject([
      { token, position: { x: 400, y: 300 }, review: { expectedSceneUpdatedAt: scene.updatedAt,
        movementPlan: { ...settings, route: route.points, cost: 10, group: {
          leaderTokenId: token.id, mode: "single-file",
          followers: [{ tokenId: ally.id, cost: 7.07, route: first.points, reviewedReactions: ["opponent"] }],
        } } } },
      { token: ally, position: { x: 350, y: 300 } },
    ]);
    expect(changes[1]?.review).toBeUndefined();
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
