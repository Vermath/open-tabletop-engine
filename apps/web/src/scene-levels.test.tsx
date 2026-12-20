import {
  seedState, type PermissionName, type Scene, type SceneLevelCommand, type SceneLevelLink, type SceneLevelOffer, type Token,
} from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { apiPost, type Snapshot } from "./api.js";
import { sceneLevelControls } from "./scene-level-client.js";
import SceneLevelEditor, { canUndoCrossing } from "./scene-level-editor.js";
import { initialLevelArea, levelArea, LevelEndpoint } from "./scene-level-endpoint.js";
import { SceneLevelMarkers, SceneLevelTools } from "./scene-level-tools.js";
import { sceneHasMapPreparation } from "./scene-map-preparation.js";
import type { WorkspaceRequests } from "./use-workspace-requests.js";

vi.mock("./api.js", async (original) => ({ ...await original<typeof import("./api.js")>(), apiPost: vi.fn() }));

const state = seedState();
const first: Scene = { ...state.scenes[0]!, name: "Ground", width: 800, height: 600, gridType: "square", gridSize: 50, walls: [], annotations: [], fog: [], lights: [] };
const other: Scene = { ...first, name: "Hidden cellar", id: "cellar", active: false };
const scout: Token = { ...state.tokens[0]!, x: 100, y: 200, name: "Scout", sceneId: first.id };
const link: SceneLevelLink = { ...initialLevelArea(first, "Spiral stair", scout), id: "passage", kind: "stairs", audience: "players", destinationSceneId: other.id };
const entry = { ...first, levels: { links: [link] } };
const exit = { ...other, levels: { links: [{ ...link, label: "Upstairs", destinationSceneId: first.id }] } };
const offer: SceneLevelOffer = { tokenId: scout.id, linkId: link.id, label: link.label, kind: link.kind };
const props = { scene: first, tokens: [scout], actors: state.actors, assets: [], selectedTokenIds: [scout.id], onLevelCommand: async () => {} };

describe("linked floor controls", () => {
  it("centres a three-cell footprint on a selected character and preserves calibrated and tiny maps", () => {
    expect(levelArea(link)).toEqual({ label: "Spiral stair", x: 50, y: 150, width: 150, height: 150 });
    expect(initialLevelArea({ ...first, gridOrigin: { x: 4.5, y: 2.5 } }, "A", scout)).toMatchObject({ x: 54.5, y: 152.5 });
    expect(initialLevelArea({ ...first, gridType: "gridless", width: 1, height: 6 }, "B")).toEqual({ label: "B", x: 0, y: 0, width: 1, height: 6 });
    expect(initialLevelArea(first, "Edge", { ...scout, x: 750, y: 550 })).toMatchObject({ x: 650, y: 450 });
    expect(sceneHasMapPreparation({ ...entry, foregroundTiles: [], mapPins: [], difficultTerrain: [], coverOverrides: [] }, [])).toBe(true);
  });

  it("renders both positions in scene coordinates, including hex grids and a keyboard alternative", () => {
    const area = renderToStaticMarkup(<LevelEndpoint title="Entrance" scene={{ ...first, gridType: "hex-flat" }}
      assets={[]} tokens={[scout]} value={link} onChange={() => {}} />);
    expect(area).toContain('aria-label="Place entrance on Ground"');
    expect(area).toContain('data-grid="hex-flat"');
    expect(area).toContain('aria-label="Entrance width"');
    expect(area).toContain('data-level-handle="se"');
    expect(area).toContain('left:6.25%;top:25%;width:18.75%;height:25%');
    expect(area).not.toContain(other.name);
    expect(renderToStaticMarkup(<SceneLevelMarkers scene={entry} />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<SceneLevelMarkers scene={first} />)).toBe("");
  });

  it("offers only a visible, unlocked traveller an explicit choice, without sending the other floor", () => {
    const render = (tokens: Token[] = [scout], offers: SceneLevelOffer[] = [offer]) =>
      renderToStaticMarkup(<SceneLevelTools {...props} tokens={tokens} offers={offers} />);
    expect(render()).toContain("Take Spiral stair");
    expect(render()).not.toContain(other.id);
    expect(render()).not.toContain("Levels");
    expect(render([scout], [])).toBe("");
    for (const patch of [{ hidden: true }, { locked: true }, { sceneId: other.id }]) expect(render([{ ...scout, ...patch }])).toBe("");
    const multiple = render([scout], [offer, { ...offer, label: "A <script> gate", linkId: "door", kind: "portal" }]);
    expect(multiple).toContain('aria-label="Traveller and passage"');
    expect(multiple).toContain("A &lt;script&gt; gate");
    expect(multiple).not.toContain("<script>");
  });

  it("distinguishes a private view, paired passage setup and table movement", () => {
    const controls = { ...props, levelScenes: [entry, exit], onClose: () => {}, onSelectLevel: () => true };
    const markup = renderToStaticMarkup(<SceneLevelEditor {...controls} scene={entry} canMoveLevelParty />);
    expect(markup).toContain('aria-label="View Hidden cellar"');
    expect(markup).toContain("Players can cross");
    expect(markup).toContain("Move party");
    const editor = renderToStaticMarkup(<SceneLevelEditor {...controls} levelScenes={[first, other]} />);
    expect(editor).toContain("Add passage");
    expect(editor).toContain("Allow players to cross");
    expect(editor).toContain("Only a GM");
    expect(editor).toContain("Landing label");
    expect(renderToStaticMarkup(<SceneLevelTools {...controls} />)).toContain('aria-label="Levels"');
  });

  it("withdraws undo after another movement or either map changes", () => {
    const at = first.updatedAt;
    const undo = { id: "crossing", activated: false, at, fromSceneId: first.id, toSceneId: other.id,
      tokens: [{ id: scout.id, x: scout.x, y: scout.y, admitted: false }] };
    const source = { ...entry, levels: { ...entry.levels, undo } };
    const destination = { ...exit, levels: { ...exit.levels, undo } };
    const traveller = { ...scout, sceneId: other.id, updatedAt: at };
    expect(canUndoCrossing(source, [source, destination], [traveller])).toBe(true);
    expect(canUndoCrossing(source, [source, { ...destination, updatedAt: "later" }], [traveller])).toBe(false);
    expect(canUndoCrossing(destination, [source, destination], [{ ...traveller, updatedAt: "later" }])).toBe(false);
    expect(canUndoCrossing(destination, [source, destination], [])).toBe(false);
  });

  it("finds the same token in a fresh projection, without following late responses into another seat or scene", async () => {
    let current = true;
    let sceneId = first.id;
    const sceneSwitch = { current: undefined as { sceneId: string } | undefined };
    const sceneDraftDirty = { current: false };
    const moved = { ...scout, sceneId: other.id };
    const refresh = vi.fn(async () => ({ scenes: [first, other], tokens: [moved] }) as Snapshot);
    const selectScene = vi.fn(() => true);
    const requests = {
      runWorkspaceBoundAction: async (task: (request: unknown) => Promise<unknown>, finish: (result: unknown, request: unknown) => Promise<void>) => {
        const request = { controller: new AbortController() };
        await finish(await task(request), request);
      },
      workspaceBoundRequestIsCurrent: () => current,
    } as unknown as WorkspaceRequests;
    const allowed = new Set<PermissionName>(["scene.read", "token.read", "token.move"]);
    const controls = () => sceneLevelControls({ requests, refresh, selectScene, sceneSwitch, sceneDraftDirty, scenes: [entry, exit], currentSceneId: () => sceneId,
      createScene: async () => {}, hasPermission: (permission) => allowed.has(permission) });
    const command: SceneLevelCommand = { action: "travel", expectedUpdatedAt: first.updatedAt, linkId: link.id,
      tokens: [{ id: scout.id, expectedUpdatedAt: scout.updatedAt }] };
    expect(controls().levelScenes).toBeUndefined();
    await controls().onLevelCommand!(first, command);
    expect(apiPost).toHaveBeenCalledWith("/api/v1/scenes/" + first.id + "/levels", command,
      expect.objectContaining({ idempotencyKey: expect.stringContaining("shared:scene:levels:") }));
    expect(selectScene).toHaveBeenCalledWith(other.id, other.worldId);
    current = false;
    await controls().onLevelCommand!(first, command);
    current = true;
    const crossing = controls().onLevelCommand!(first, command);
    sceneSwitch.current = { sceneId: "tower" };
    await crossing;
    sceneSwitch.current = undefined;
    refresh.mockImplementationOnce(async () => {
      sceneSwitch.current = { sceneId: "tower" };
      return { scenes: [first, other], tokens: [moved] } as Snapshot;
    });
    await controls().onLevelCommand!(first, command);
    sceneSwitch.current = undefined;
    sceneDraftDirty.current = true;
    await controls().onLevelCommand!(first, command);
    sceneDraftDirty.current = false;
    sceneId = "some-other-selection";
    await controls().onLevelCommand!(first, command);
    expect(selectScene).toHaveBeenCalledTimes(1);
    allowed.delete("token.move");
    expect(controls()).toEqual({});
    allowed.add("campaign.update").add("scene.update").add("token.reveal");
    expect(controls()).toMatchObject({ levelScenes: [entry, exit], canActivateLevel: false, canMoveLevelParty: false });
  });
});
