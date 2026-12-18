import { type BoardArtInput, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiPost } from "./api.js";
import { boardArtLayout, boardArtPlacement } from "./board-art.js";
import { applyLocalBoardHistoryAction } from "./board-history.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

vi.mock("./api.js", () => ({ apiPost: vi.fn() }));
const scene = {
  id: "scn_entry", campaignId: "campaign", width: 400, height: 300, gridSize: 50, gridType: "square",
  updatedAt: "2026-11-20T00:00:00Z"
} as Scene;
const image = { id: "asset_coins", campaignId: scene.campaignId, name: "Coins", mimeType: "image/png" } as MapAsset;

function fixture(local = true) {
  let i = 0;
  const request = { controller: new AbortController(), campaignId: scene.campaignId } as WorkspaceBoundRequest;
  const options = {
    scene, canPlace: true, footprint: 1, localId: local ? () => "tok_" + ++i : undefined,
    requests: {
      async runWorkspaceBoundAction<T>(task: (value: WorkspaceBoundRequest) => Promise<T>,
        accept: (result: T, value: WorkspaceBoundRequest) => void | Promise<void>) {
        await accept(await task(request), request);
        return undefined;
      }
    },
    currentSceneForMutation: (value: Scene) => value, activeSceneId: () => scene.id,
    applySceneToSnapshot: vi.fn(), applyTokensToSnapshot: vi.fn<(tokens: Token[]) => void>(),
    pushBoardHistoryAction: vi.fn(), setActiveTokenLayer: vi.fn(), selectCanvasTokens: vi.fn(), setStatus: vi.fn()
  };
  return { options, place: boardArtPlacement(options) };
}

beforeEach(() => vi.clearAllMocks());

describe("placing library artwork", () => {
  it("wraps the whole batch instead of stacking pieces on a small scene edge", () => {
    const batch = boardArtLayout({ ...scene, width: 150 }, image.id, 6, { center: { x: 150, y: 300 } });
    expect(batch.positions).toEqual([
      { x: 0, y: 200 }, { x: 50, y: 200 }, { x: 100, y: 200 },
      { x: 0, y: 250 }, { x: 50, y: 250 }, { x: 100, y: 250 }
    ]);
    expect(() => boardArtLayout({ ...scene, width: 150, height: 50 }, image.id, 4)).toThrow("smaller");
    expect(() => boardArtLayout(scene, image.id, 1.5)).toThrow("six");
    expect(boardArtLayout({ ...scene, gridType: "gridless" }, image.id, 1, { center: { x: 42, y: 60 } }).positions).toEqual([{ x: 17, y: 35 }]);
  });

  it("places local artwork without a network request and undoes the group as one action", async () => {
    const { options, place } = fixture();
    await place(image, 6);
    const tokens = options.applyTokensToSnapshot.mock.calls[0]![0];
    expect(tokens).toHaveLength(6);
    expect(tokens.every((token) => !token.actorId && !token.visionEnabled && token.layer === "map")).toBe(true);
    expect(options.pushBoardHistoryAction).toHaveBeenCalledExactlyOnceWith({ kind: "tokens.create", tokens });
    const action = options.pushBoardHistoryAction.mock.calls[0]![0];
    expect(applyLocalBoardHistoryAction(tokens, action, "undo").tokens).toEqual([]);
    expect(applyLocalBoardHistoryAction([], action, "redo").tokens).toEqual(tokens);
    expect(options.selectCanvasTokens).toHaveBeenCalledWith(tokens.map((token) => token.id));
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("sends one revision-guarded command, preserves layer and size, and keeps the original intent on failure", async () => {
    const { options, place } = fixture(false);
    vi.mocked(apiPost).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ tokens: [{ id: "new" }], sceneUpdatedAt: "next" });
    const placement = { layer: "player" as const, cells: 2, center: { x: 110, y: 150 } };
    await expect(place(image, 1, placement)).rejects.toThrow("offline");
    expect(options.pushBoardHistoryAction).not.toHaveBeenCalled();
    await place(image, 1, placement);
    expect(apiPost).toHaveBeenCalledTimes(2);
    const [first, retry] = vi.mocked(apiPost).mock.calls;
    expect(first![0]).toBe("/api/v1/scenes/scn_entry/tokens/art");
    expect(first![1] as BoardArtInput).toMatchObject({
      layer: "player", width: 100, height: 100, expectedUpdatedAt: scene.updatedAt, positions: [{ x: 50, y: 100 }]
    });
    expect(retry![2]?.idempotencyKey).toBeTruthy();
    expect(retry![2]?.idempotencyKey).toBe(first![2]?.idempotencyKey);
    expect(options.applySceneToSnapshot).toHaveBeenCalledWith({ ...scene, updatedAt: "next" });
    expect(options.setActiveTokenLayer).toHaveBeenCalledWith("player");
  });

  it("refuses stale scene, wrong campaign and permission changes before touching the board", async () => {
    const { options, place } = fixture(false);
    await expect(place({ ...image, campaignId: "elsewhere" })).rejects.toThrow("original scene");
    options.activeSceneId = () => "another scene";
    await expect(place(image)).rejects.toThrow("original scene");
    options.canPlace = false;
    await expect(place(image)).rejects.toThrow("cannot place");
    expect(apiPost).not.toHaveBeenCalled();
  });
});
