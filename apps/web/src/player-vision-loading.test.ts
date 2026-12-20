import { seedState, type VisionSnapshot } from "@open-tabletop/core";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { applySceneVision, workspaceScene } from "./player-scene-visibility.js";
import { matchPlayerVision } from "./realtime-workspace-load.js";

const newer = "2026-07-18T01:00:01.000Z";

function table() {
  const snapshot = createBlankCanvasDemoSnapshot("2026-07-18T01:00:00.000Z");
  const seat = snapshot.members[0]!;
  snapshot.membershipScope = { campaignId: seat.campaignId, userId: seat.userId, sessionEpoch: 1 };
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
  get.mockResolvedValue({ ...sight, sceneId: upper.id, sceneUpdatedAt: upper.updatedAt, visibleTokens: [] });
  expect(workspaceScene(snapshot, "removed")).toBe(upper);
  expect((await matchPlayerVision(snapshot, "removed")).vision?.sceneId).toBe(upper.id);
  expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/tower/vision?includeTokens=true");
  expect(snapshot.scenes[0]).toBe(former);
});

it("replaces another viewer's sight without requesting token data for a seat without token.read", async () => {
  const { snapshot, seat, former, live, sight, get } = table();
  seat.permissions = ["campaign.read", "scene.read"];
  snapshot.vision = { ...sight, userId: "another-player" };
  get.mockResolvedValue({ ...sight, sceneUpdatedAt: live.updatedAt });
  expect((await matchPlayerVision(snapshot, former.id)).vision).toEqual(sight);
  expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/gatehouse/vision");
});

it("keeps the current fog and tokens until the matching artwork revision arrives", () => {
  const { snapshot, live, sight } = table();
  snapshot.vision = sight;
  snapshot.tokens = [{ ...seedState().tokens[0]!, sceneId: live.id }];
  const unmasked = { ...sight, fogActive: false, sceneUpdatedAt: newer };
  expect(applySceneVision(snapshot, unmasked)).toBe(snapshot);
  expect(applySceneVision(snapshot, { ...unmasked, visibleTokens: [] })).toBe(snapshot);
  const current = { ...unmasked, sceneUpdatedAt: live.updatedAt };
  expect(applySceneVision(snapshot, current).vision?.fogActive).toBe(false);
  expect(applySceneVision(snapshot, { ...current, visibleTokens: [] }).tokens).toEqual([]);
});

it("reloads the displayed map once when a write races the opening vision read", async () => {
  const { snapshot, former, live, sight, get } = table();
  get.mockResolvedValue({ ...sight, sceneUpdatedAt: newer, visibleTokens: [] });
  const fresh = { ...snapshot, scenes: [former, { ...live, updatedAt: newer }], vision: sight, eventSequence: 1 };
  const reload = vi.fn(async () => fresh);
  await expect(matchPlayerVision(snapshot, former.id, reload)).resolves.toBe(fresh);
  expect(reload).toHaveBeenCalledExactlyOnceWith(live.id);
  expect(get).toHaveBeenCalledOnce();
});

it("rechecks the fresh map without looping if its vision changes again", async () => {
  const { snapshot, former, live, sight, get } = table();
  get.mockResolvedValueOnce({ ...sight, sceneUpdatedAt: newer, visibleTokens: [] })
    .mockResolvedValueOnce({ ...sight, sceneUpdatedAt: "2026-07-18T01:00:02.000Z", visibleTokens: [] });
  const reload = vi.fn(async () => ({ ...snapshot, scenes: [former, { ...live, updatedAt: newer }] }));
  await expect(matchPlayerVision(snapshot, former.id, reload)).rejects.toThrow("The visible map changed");
  expect(reload).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledTimes(2);
});

it.each(["user", "campaign", "session"])("rejects an opening retry from a different %s", async change => {
  const { snapshot, former, sight, get } = table();
  get.mockResolvedValue({ ...sight, sceneUpdatedAt: newer, visibleTokens: [] });
  const fresh = structuredClone(snapshot);
  fresh.vision = sight;
  if (change === "user") fresh.session!.user.id = "other";
  if (change === "campaign") fresh.membershipScope!.campaignId = "other";
  if (change === "session") fresh.membershipScope!.sessionEpoch++;
  await expect(matchPlayerVision(snapshot, former.id, async () => fresh)).rejects.toThrow("The visible map changed");
  expect(get).toHaveBeenCalledOnce();
});

it.each([
  { userId: "another-player", sceneUpdatedAt: newer },
  { sceneId: "another-map", sceneUpdatedAt: newer },
  { sceneUpdatedAt: "2026-07-18T00:00:00.000Z" },
  { sceneUpdatedAt: "unknown" },
  { sceneUpdatedAt: undefined },
])("rejects a mismatched or unstamped view %j before exposing the new map", async (mismatch) => {
  const { snapshot, former, sight, get } = table();
  const reload = vi.fn(async () => snapshot);
  get.mockResolvedValue({ ...sight, visibleTokens: [], ...mismatch });
  await expect(matchPlayerVision(snapshot, former.id, reload)).rejects.toThrow("The visible map changed");
  expect(reload).not.toHaveBeenCalled();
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
