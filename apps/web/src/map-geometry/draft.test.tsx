import type { LightSource, Scene, Wall } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { clearDeviceGroup, readDeviceGroups } from "../device-records.js";
import { reviewTrace, type TraceDraft } from "../map-trace/draft.js";
import { refineTrace } from "../map-trace/refine.js";
import { privateMapDraftKey } from "../private-map-draft-key.js";
import { geometryDraft, recoverGeometry, validGeometryDraft } from "./draft.js";
import { problem, resizeLight } from "./edit.js";
import { reviewGeometry } from "./review.js";
import { openGeometryDraft as open, useGeometryHistory } from "./use-geometry-history.js";
import { geometryScene } from "./use-scene-geometry.js";

const demo = createBlankCanvasDemoSnapshot("2026-12-18T01:00:00.000Z");
const gm = { ...demo.members[0]!, active: true };
const later = "2026-12-18T02:00:00.000Z";
const wall: Wall = { id: "wall", kind: "wall", x1: 0, y1: 0, x2: 100, y2: 0, blocksVision: true };
const untouched = { ...wall, id: "untouched", y1: 90, y2: 90 };
const door: Wall = { ...wall, id: "private", y1: 40, y2: 40, kind: "door", concealed: true, blocksMovement: true };
const torch: LightSource = { id: "torch", x: 80, y: 80, radius: 45, color: "#ffa055", animation: "flicker" };
const base: Scene = { ...demo.scenes[0]!, walls: [wall, untouched], lights: [torch], name: "Private chamber", metadata: { note: "unrelated" } };
const moved = { ...wall, x2: 160 };
const local = { walls: [moved, untouched, door], lights: [] };
const copy = geometryDraft(base, local)!;
const key = privateMapDraftKey("map-geometry", base, gm);

function browser() {
  const values = new Map<string, string>();
  const storage = {
    get length() { return values.size; },
    key: (i: number) => [...values.keys()][i] ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    getItem: vi.fn((key: string) => values.get(key) ?? null),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return storage;
}
afterEach(() => vi.unstubAllGlobals());

describe("refining reviewed trace additions", () => {
  const scan: TraceDraft = {
    cell: 50, existing: 1, detail: "balanced", enabled: { wall: true, light: true, door: false },
    items: [
      { id: "line", kind: "wall", x1: 300, y1: 250, x2: 440, y2: 250, score: .97, open: false },
      { id: "candidate", kind: "door", x1: 440, y1: 250, x2: 520, y2: 250, score: 1, open: true },
      { id: "glow", kind: "light", x: 380, y: 340, color: "#ab34ef", radius: 60, score: .96 },
    ],
  };
  const patch = reviewTrace(base, base, scan).patch!;

  it("retains the selection and accepted features, with no rejected candidates or image data", () => {
    const storage = browser();
    const { incoming, selection } = refineTrace(base, patch, key, "glow");
    expect(selection).toEqual({ type: "light", id: "glow" });
    const raw = storage.getItem(key!)!;
    expect(raw).toContain("glow");
    expect(raw).not.toMatch(/score|include|candidate|existing|untouched|torch|unrelated/);
    function Editor() {
      const history = useGeometryHistory(base, selection, key, incoming);
      expect(history.hasStoredCopy()).toBe(true);
      expect(history.canUndo).toBe(true);
      expect(history.status).toBe("saved");
      expect(reviewGeometry(history.base, base, history.geometry, []).patch).toEqual(patch);
      return null;
    }
    renderToStaticMarkup(<Editor />);
    expect(storage.getItem(key!)).toBe(raw);
    const practice = refineTrace(base, patch, undefined, "candidate");
    expect(practice.selection.id).toBe("line");
    expect(practice.incoming.snapshot().status).toBe("idle");
    expect(practice.incoming.snapshot().value).toEqual(incoming.snapshot().value);
    expect(storage.length).toBe(1);
  });

  it("rejects stale or destructive patches and never overwrites an existing or racing draft", () => {
    const storage = browser();
    expect(() => refineTrace({ ...base, updatedAt: later }, patch, key)).toThrow("latest scene");
    expect(() => refineTrace(base, { ...patch, lights: [] }, key)).toThrow("Only new");
    expect(storage.length).toBe(0);
    open(key).setValue(copy);
    const original = storage.getItem(key!)!;
    expect(() => refineTrace(base, patch, key)).toThrow("draft already exists");
    expect(storage.getItem(key!)).toBe(original);
    storage.removeItem(key!);
    storage.getItem.mockImplementationOnce(() => { storage.setItem(key!, original); return null; });
    expect(() => refineTrace(base, patch, key)).toThrow("draft already exists");
    expect(storage.getItem(key!)).toBe(original);
    storage.setItem(key!, "newer editor format");
    expect(() => refineTrace(base, patch, key)).toThrow("draft already exists");
    expect(storage.getItem(key!)).toBe("newer editor format");
  });

  it("keeps the same conflict check while the editor loads", () => {
    const storage = browser();
    const { incoming } = refineTrace(base, patch, key);
    const approved = incoming.snapshot();
    const other = open(key);
    other.setValue(copy);
    incoming.reset(null, approved);
    expect(incoming.snapshot().status).toBe("conflict");
    expect(open(key).snapshot().value).toEqual(copy);
    expect(storage.length).toBe(1);
  });
});

describe("private wall and light recovery", () => {
  it("edits a wall and restores resized one-zone lights from an older import without mutating it", () => {
    browser();
    const persisted = { ...base, lights: [
      { ...torch, brightRadius: 0, dimRadius: 45 },
      { ...torch, id: "beacon", x: 170, brightRadius: 45, dimRadius: 0 },
    ] };
    const scene = geometryScene(persisted);
    expect(geometryScene(scene)).toBe(scene);
    const walls = [moved, untouched];
    expect(problem(scene, { ...scene, walls })).toBeUndefined();
    expect(reviewGeometry(scene, scene, { ...scene, walls }, []).patch).toEqual({ walls, expectedUpdatedAt: scene.updatedAt });
    const lights = scene.lights.map((light) => resizeLight(light, 90));
    expect(lights[0]).toMatchObject({ radius: 90, dimRadius: 90 });
    expect(lights[0]?.brightRadius).toBeUndefined();
    expect(lights[1]).toMatchObject({ radius: 90, brightRadius: 90 });
    expect(lights[1]?.dimRadius).toBeUndefined();
    open(key).setValue(geometryDraft(scene, { walls, lights }));
    const restored = open(key).snapshot();
    expect(restored.status).toBe("restored");
    const latest = geometryScene(structuredClone(persisted));
    const recovered = recoverGeometry(latest, restored.value);
    expect(recovered.blocked).toBeUndefined();
    expect(reviewGeometry(recovered.base, latest, recovered.local!, []).patch)
      .toEqual({ expectedUpdatedAt: latest.updatedAt, walls, lights });
    expect(persisted.lights[0]?.brightRadius).toBe(0);
    expect(persisted.lights[1]?.dimRadius).toBe(0);
  });

  it("keeps only the touched IDs and recovers them as one undoable edit", () => {
    const storage = browser();
    expect(key).toContain("otte:draft:map-geometry:v1:");
    expect(copy.before).toEqual({ walls: [wall], lights: [torch] });
    expect(copy.after).toEqual({ walls: [moved, door], lights: [] });
    expect(geometryDraft(base, structuredClone(base))).toBeNull();
    open(key).setValue(copy);
    const raw = storage.getItem(key!)!;
    expect(raw).not.toMatch(/Private chamber|unrelated|untouched|session|userId/);
    function Editor() {
      const history = useGeometryHistory(base, undefined, key);
      expect(history.status).toBe("restored");
      expect(history.canUndo).toBe(true);
      expect(history.geometry).toEqual(local);
      expect(reviewGeometry(history.base, base, history.geometry, []).patch)
        .toEqual({ expectedUpdatedAt: base.updatedAt, ...local });
      return null;
    }
    renderToStaticMarkup(<Editor />);
    expect(storage.getItem(key!)).toBe(raw);
    const fresh = open(key);
    fresh.setValue(null);
    expect(storage.length).toBe(0);
  });

  it("keeps independent edits and forces review before a new revision can be saved", () => {
    const other = { ...untouched, x1: 54 };
    const lamp = { ...torch, id: "new", y: 230 };
    const remote = { ...base, walls: [other, wall], lights: [lamp, torch], updatedAt: later };
    const draft = recoverGeometry(remote, copy);
    const review = reviewGeometry(draft.base, remote, draft.local!, []);
    expect(review.patch).toBeUndefined();
    expect(review.merged).toEqual({ walls: [other, moved, door], lights: [lamp] });
    expect(reviewGeometry(remote, remote, review.merged!, []).patch).toEqual({ expectedUpdatedAt: later, ...review.merged });
    expect(geometryDraft(remote, review.merged!)!.after).toEqual(copy.after);
    for (const conflict of [
      { ...remote, lights: [lamp, { ...torch, radius: 75 }] },
      { ...remote, walls: [other] },
      { ...remote, walls: [other, { ...wall, x2: 65 }] },
      { ...remote, walls: [other, wall, { ...door, concealed: false }] },
    ]) {
      const restored = recoverGeometry(conflict, copy);
      expect(reviewGeometry(restored.base, conflict, restored.local!, []).message).toContain("same feature");
    }
    const applied = { ...base, ...local, updatedAt: later };
    const retry = recoverGeometry(applied, copy);
    expect(reviewGeometry(retry.base, applied, retry.local!, []).changed).toBe(false);
  });

  it("never draws an old draft on another grid or background, or a malformed feature", () => {
    for (const scene of [{ ...base, gridSize: 77 }, { ...base, backgroundAssetId: "another" }, { ...base, id: "other" }]) {
      const restored = recoverGeometry(scene, copy);
      expect(restored.blocked).toContain("different map");
      expect(restored.local).toBeUndefined();
    }
    expect(validGeometryDraft(copy)).toBe(true);
    for (const invalid of [
      null, { ...copy, unrelated: "token" }, { ...copy, before: {} }, { ...copy, revision: 5 },
      ...[null, wall, { ...wall, id: "invalid", kind: "paper" }, { ...wall, y1: null }, { ...wall, open: "true" },
        { ...wall, blocksVisionFrom: true }, { ...wall, secretMetadata: "private" }].map((value) =>
          ({ ...copy, after: { walls: [wall, value], lights: [] } })),
      ...[null, { ...torch, brightRadius: NaN }, { ...torch, color: "url(external)" }, { ...torch, intensity: -1 }].map((value) =>
          ({ ...copy, after: { walls: [], lights: [value] } })),
    ]) expect(validGeometryDraft(invalid)).toBe(false);
    const outside = { ...copy, after: { walls: [{ ...wall, x2: base.width + 10 }], lights: [] } };
    expect(recoverGeometry(base, outside).local).toBeUndefined();
  });

  it("checks access before reading any bytes and respects a device reset in another tab", () => {
    const storage = browser();
    const editor = open(key);
    editor.setValue(copy);
    const saved = editor.snapshot();
    expect(editor.hasStoredCopy(saved)).toBe(true);
    storage.getItem.mockClear();
    for (const inactive of [
      { ...gm, role: "assistant_gm" as const }, { ...gm, role: "player" as const }, { ...gm, active: false },
      { ...gm, userId: "someone-else" }, { ...gm, campaignId: "elsewhere" },
      { ...gm, permissions: gm.permissions.filter((p) => p !== "token.reveal") },
    ]) {
      const blocked = privateMapDraftKey("map-geometry", base, inactive);
      expect(blocked).toBeUndefined();
      expect(open(blocked).snapshot().value).toBeNull();
    }
    expect(storage.getItem).not.toHaveBeenCalled();
    for (const changed of [{ ...gm, id: "elsewhere" }, { ...gm, updatedAt: later }, { ...gm, role: "owner" as const }]) {
      expect(open(privateMapDraftKey("map-geometry", base, changed)).snapshot().value).toBeNull();
    }
    expect(readDeviceGroups({ ...gm, role: "assistant_gm" }, "", storage)).toEqual([]);
    const groups = readDeviceGroups(gm, "", storage);
    expect(groups.map(({ category }) => category)).toEqual(["drafts"]);
    clearDeviceGroup(groups[0]!, storage);
    expect(editor.hasStoredCopy(saved)).toBe(false);
    editor.setValue({ ...copy });
    expect(editor.snapshot().status).toBe("conflict");
    expect(open(key).snapshot().value).toBeNull();
  });
});
