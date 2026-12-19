import { seedState, type VisionSnapshot } from "@open-tabletop/core";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { workspaceScene } from "./player-scene-visibility.js";
import { matchPlayerVision } from "./realtime-workspace-load.js";

function table() {
  const snapshot = createBlankCanvasDemoSnapshot("2026-07-18T01:00:00.000Z");
  const seat = snapshot.members[0]!;
  seat.role = "player";
  seat.permissions = ["campaign.read", "scene.read", "token.read"];
  const former = snapshot.scenes[0]!;
  const live = { ...former, id: "gatehouse" };
  former.active = false;
  former.permissions = { [seat.userId]: ["scene.read"] };
  snapshot.scenes.push(live);
  const sight: VisionSnapshot = { sceneId: live.id, userId: seat.userId, fogActive: true, polygons: [] };
  const get = vi.spyOn(api, "apiGet").mockRejectedValue(new Error("Unexpected vision request"));
  return { snapshot, seat, former, live, sight, get };
}

afterEach(() => vi.restoreAllMocks());

it("loads sight for the live map and replaces only that map's visible tokens when the prior one stays readable", async () => {
  const { snapshot, former, live, sight, get } = table();
  const prior = { ...seedState().tokens[0]!, sceneId: former.id };
  const hidden = { ...prior, sceneId: live.id, id: "hidden" };
  const revealed = { ...hidden, id: "guide" };
  snapshot.tokens = [prior, hidden];
  get.mockResolvedValue({ ...sight, sceneUpdatedAt: live.updatedAt, visibleTokens: [revealed] });
  expect(workspaceScene(snapshot, former.id)).toBe(live);
  const aligned = await matchPlayerVision(snapshot, former.id);
  expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/gatehouse/vision?includeTokens=true");
  expect(aligned.vision).toEqual(sight);
  expect(aligned.tokens).toEqual([prior, revealed]);
  expect(snapshot.tokens).toEqual([prior, hidden]);
  await expect(matchPlayerVision(aligned, former.id)).resolves.toBe(aligned);
  expect(get).toHaveBeenCalledOnce();
});

it("reuses sight for an occupied floor and loads the first floor in display order when selection is lost", async () => {
  const { snapshot, former, live, sight, get } = table();
  former.occupiedLevel = true;
  expect(workspaceScene(snapshot, former.id)).toBe(former);
  await expect(matchPlayerVision(snapshot, former.id)).resolves.toBe(snapshot);
  expect(get).not.toHaveBeenCalled();
  const upper = { ...live, id: "tower", active: false, occupiedLevel: true, sortOrder: 0 };
  snapshot.scenes = [former, upper];
  get.mockResolvedValue({ ...sight, sceneId: upper.id, visibleTokens: [] });
  expect(workspaceScene(snapshot, "removed")).toBe(upper);
  expect((await matchPlayerVision(snapshot, "removed")).vision?.sceneId).toBe(upper.id);
  expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/tower/vision?includeTokens=true");
  expect(snapshot.scenes[0]).toBe(former);
});

it("replaces another viewer's sight without requesting token data for a seat without token.read", async () => {
  const { snapshot, seat, former, sight, get } = table();
  seat.permissions = ["campaign.read", "scene.read"];
  snapshot.vision = { ...sight, userId: "another-player" };
  get.mockResolvedValue(sight);
  expect((await matchPlayerVision(snapshot, former.id)).vision).toEqual(sight);
  expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/gatehouse/vision");
});

it.each([
  { userId: "another-player" },
  { sceneId: "another-map" },
  { sceneUpdatedAt: "2026-07-18T00:00:00.000Z" },
])("rejects a mismatched or stale view %j before exposing the new map", async (mismatch) => {
  const { snapshot, former, sight, get } = table();
  get.mockResolvedValue({ ...sight, visibleTokens: [], ...mismatch });
  await expect(matchPlayerVision(snapshot, former.id)).rejects.toThrow("The visible map changed");
  expect(snapshot.vision?.sceneId).toBe(former.id);
});

it("never asks for player sight on an editor's prep map or without an active seat", async () => {
  const { snapshot, seat, former, get } = table();
  seat.permissions = ["scene.read", "scene.update"];
  snapshot.vision = undefined;
  expect(workspaceScene(snapshot, former.id)).toBe(former);
  await expect(matchPlayerVision(snapshot, former.id)).resolves.toBe(snapshot);
  seat.active = false;
  await expect(matchPlayerVision(snapshot, former.id)).resolves.toBe(snapshot);
  expect(get).not.toHaveBeenCalled();
});
