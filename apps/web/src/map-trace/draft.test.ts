import type { MapAsset, Scene, Wall } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiPatch } from "../api.js";
import type { TraceResult } from "./analysis.js";
import { buildTraceDraft, includesItem, overlapsLine, reviewTrace, shownItems, splitForDoor, toggleGroup, type ProposedLine } from "./draft.js";
import { canTraceImage, traceFrame } from "./frame.js";
import { saveMapTrace } from "./save.js";

vi.mock("../api.js", () => ({ apiPatch: vi.fn() }));
afterEach(() => vi.clearAllMocks());

const revision = "2026-11-19T00:00:00.000Z";
const nextRevision = "2026-11-19T00:00:01.000Z";
const scene: Scene = {
  id: "scene_1", campaignId: "campaign", backgroundAssetId: "map", name: "Bastion",
  createdAt: revision, updatedAt: revision, width: 1000, height: 900,
  gridSize: 50, gridOrigin: { x: 11.75, y: 18.25 }, gridType: "square", active: true, sortOrder: 0,
  fog: [], annotations: [], walls: [], lights: [], weather: { kind: "rain", intensity: 23 }, metadata: { note: "keep" },
};
const asset: MapAsset = {
  id: "map", name: "Bastion", url: "/api/v1/assets/map/blob", campaignId: "campaign", mimeType: "image/webp", sizeBytes: 256,
  createdAt: revision, updatedAt: revision,
};
const frame = traceFrame(scene, { width: 2000, height: 1200 }, { width: 500, height: 300 });
const result: TraceResult = {
  cell: 25,
  segments: [
    { x1: 20, y1: 60, x2: 100, y2: 60, gap: false, score: 1 },
    { x1: 130, y1: 60, x2: 220, y2: 60, gap: false, score: 0.82 },
    { x1: 100, y1: 60, x2: 130, y2: 60, gap: true, score: 0.82 },
    { x1: 130, y1: 60, x2: 130, y2: 240, gap: false, score: 0.63 },
  ],
  lights: [{ x: 275.25, y: 175.625, color: "#ffbb44", score: 0.64 }],
};

describe("trace review", () => {
  it("keeps pixel analysis to uploaded and local still raster images", () => {
    expect(canTraceImage(asset)).toBe(true);
    expect(canTraceImage({ ...asset, url: "blob:https://local.example/origin" })).toBe(true);
    for (const mimeType of ["video/webm", "text/plain", "image/gif", "image/svg+xml"]) {
      expect(canTraceImage({ ...asset, mimeType })).toBe(false);
    }
    for (const url of ["https://remote.example/map.png", "/api/v1/assets/other/blob", "data:image/png,"]) {
      expect(canTraceImage({ ...asset, url })).toBe(false);
    }
    expect(canTraceImage({ ...asset, image: { width: 200, height: 100, animated: true } })).toBe(false);
  });

  it("uses the actual map rectangle and retains letterboxing, authored scale and offset", () => {
    const draft = buildTraceDraft(scene, frame, result, "review");
    expect(frame).toEqual({ width: 1000, height: 600, scaleX: 2, scaleY: 2 });
    expect(draft.cell).toBe(50);
    const reviewed = reviewTrace(scene, scene, draft);
    expect(reviewed).toMatchObject({ counts: { wall: 2, door: 0, light: 1 }, count: 3 });
    expect(Object.keys(reviewed.patch!).sort()).toEqual(["expectedUpdatedAt", "lights", "walls"]);
    expect(reviewed.patch?.walls).toMatchObject([
      { kind: "wall", x1: 40, y1: 120, x2: 200, y2: 120, blocksMovement: true, blocksVision: true },
      { kind: "wall", x1: 260, y1: 120, x2: 440, y2: 120 },
    ]);
    expect(reviewed.patch?.lights).toMatchObject([{ x: 550.5, y: 351.25, radius: 125, color: "#ffbb44" }]);
    expect(scene.walls).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(reviewTrace(scene, scene, { ...draft, detail: "strong" }).count).toBe(1);
    expect(reviewTrace(scene, scene, { ...draft, detail: "fine" }).count).toBe(4);
    const doorsOnly = toggleGroup(toggleGroup(toggleGroup(draft, "wall", false), "light", false), "door", true);
    const doors = reviewTrace(scene, scene, doorsOnly);
    expect(doors.patch?.walls).toMatchObject([{ x1: 200, x2: 260, kind: "door", open: true }]);
    expect(doors.patch?.lights).toBeUndefined();
    expect(reviewTrace(scene, scene, toggleGroup(doorsOnly, "door", false)).patch).toBeUndefined();
  });

  it("protects existing walls, openings and even darkness while allowing crossings", () => {
    const door: Wall = { id: "old", x1: 178, y1: 121, x2: 140, y2: 121, kind: "door", open: true, blocksVision: true };
    const existing: Scene = {
      ...scene, walls: [door],
      lights: [{ id: "old_darkness", kind: "darkness", magical: true, x: 560, y: 348, radius: 48, color: "#171717" }],
    };
    const draft = buildTraceDraft(existing, frame, result, "review");
    expect(draft.existing).toBe(2);
    expect(overlapsLine(door, { x1: 150, x2: 150, y1: 50, y2: 300 }, 50)).toBe(false);
    expect(overlapsLine(door, { x1: 178, x2: 270, y1: 121, y2: 121 }, 50)).toBe(false);
    const review = reviewTrace(existing, existing, draft);
    expect(review.patch?.walls).toHaveLength(2);
    expect(review.patch?.walls?.[0]).toBe(door);
    expect(review.patch?.lights).toBeUndefined();
    const next = { ...existing, ...review.patch, updatedAt: nextRevision };
    expect(reviewTrace(next, next, buildTraceDraft(next, frame, result, "second")).count).toBe(0);
  });

  it("splits a diagonal wall exactly, retaining individual edits through changes in detail", () => {
    const draft = buildTraceDraft(scene, frame, result, "review");
    const wall: ProposedLine = { id: "manual", kind: "wall", x1: 80, y1: 100, x2: 200, y2: 260, score: 0.48, open: false };
    const parts = splitForDoor(wall, draft.cell, "split");
    expect(parts.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([[80, 100, 125, 160], [125, 160, 155, 200], [155, 200, 200, 260]]);
    expect(parts[1]).toMatchObject({ kind: "door", open: true });
    expect(parts.every((p) => includesItem(draft, p))).toBe(true);
    const adjusted = { ...draft, items: parts.map((part) => ({ ...part, score: 0.48 })), detail: "strong" as const };
    expect(shownItems(adjusted)).toHaveLength(3);
    expect(reviewTrace(scene, scene, adjusted).count).toBe(3);
  });

  it("requires fresh approval after a concurrent edit and disallows coordinate-system changes", () => {
    const draft = buildTraceDraft(scene, frame, result, "review");
    const liveScene = { ...scene, updatedAt: nextRevision };
    expect(reviewTrace(scene, liveScene, draft)).toMatchObject({ issue: expect.stringContaining("latest") });
    expect(reviewTrace(scene, liveScene, draft).patch).toBeUndefined();
    expect(reviewTrace(liveScene, liveScene, draft).patch?.expectedUpdatedAt).toBe(nextRevision);
    const conflict = { ...liveScene, walls: [{ id: "another", x1: 100, x2: 200, y1: 121, y2: 121, blocksVision: true }] };
    expect(reviewTrace(conflict, conflict, draft)).toMatchObject({ problemId: draft.items[0]!.id, issue: expect.stringContaining("overlaps") });
    for (const change of [{ gridOrigin: { x: 10, y: 10 } }, { width: 1040 }, { backgroundAssetId: "another" }, { gridType: "gridless" as const }]) {
      expect(reviewTrace(scene, { ...liveScene, ...change }, draft).issue).toContain("Reopen");
    }
  });

  it("blocks invalid edits without silently omitting a selected item", () => {
    const draft = buildTraceDraft(scene, frame, result, "review");
    const first = draft.items[0] as ProposedLine;
    for (const change of [{ x1: NaN }, { x1: -1 }, { y1: 901 }, { x1: first.x2, y1: first.y2 }]) {
      const invalid = { ...draft, items: [{ ...first, ...change }, ...draft.items.slice(1)] };
      const review = reviewTrace(scene, scene, invalid);
      expect(review.problemId).toBe(first.id);
      expect(review.patch).toBeUndefined();
      expect(reviewTrace(scene, scene, toggleGroup(invalid, "wall", false)).patch?.lights).toHaveLength(1);
    }
  });

  it("saves a single reviewed revision, with a stable retry key and a separate local-only path", async () => {
    const draft = buildTraceDraft(scene, frame, result, "review");
    const patch = reviewTrace(scene, scene, draft).patch!;
    const controller = new AbortController();
    const local = await saveMapTrace(scene, patch, true, controller.signal);
    expect(local).toMatchObject({ metadata: scene.metadata, gridOrigin: scene.gridOrigin, weather: scene.weather, lights: patch.lights });
    expect(local).not.toHaveProperty("expectedUpdatedAt");
    await expect(saveMapTrace({ ...scene, updatedAt: nextRevision }, patch, false, controller.signal)).rejects.toThrow("latest");
    expect(apiPatch).not.toHaveBeenCalled();
    for (let attempt = 0; attempt < 2; attempt++) await saveMapTrace(scene, patch, false, controller.signal);
    expect(apiPatch).toHaveBeenCalledTimes(2);
    const [one, two] = vi.mocked(apiPatch).mock.calls;
    expect(one).toEqual(two);
    expect(one).toEqual(["/api/v1/scenes/scene_1", patch, { signal: controller.signal, idempotencyKey: expect.stringContaining("scene:trace") }]);
    controller.abort();
    await expect(saveMapTrace(scene, patch, false, controller.signal)).rejects.toThrow();
    expect(apiPatch).toHaveBeenCalledTimes(2);
  });
});
