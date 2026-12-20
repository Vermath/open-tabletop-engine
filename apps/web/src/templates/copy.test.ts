import type { Scene, SceneAnnotation } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../api.js";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { aimArea, templateFields } from "./aim.js";
import { currentTemplate, mapCopyScope, templateCatalog } from "./catalog.js";
import { recheckTemplate } from "./copy.js";

const snapshot = createBlankCanvasDemoSnapshot("2026-12-17T15:45:57.000Z");
const member = snapshot.members[0]!;
const { userId, campaignId } = member;
const target: Scene = { ...snapshot.scenes[0]!, id: "target", gridSize: 40 };
const area: SceneAnnotation = {
  sceneId: "origin", id: "storm", createdByUserId: "private-author", kind: "template", label: "private title",
  groupLabel: "secret ritual", groupId: "secret-1", affectedTokenIds: ["hidden-sentry"], effectHint: "1 target",
  visibility: "gm", radius: 240, color: "#457abc", snapToGrid: true, templateShape: "circle", points: [{ x: 88, y: 42 }],
  templateDamageFormula: "3d6+2", templateDamageType: "cold", templateSaveAbility: "wisdom", templateSaveDc: 15,
  createdAt: target.createdAt, updatedAt: target.updatedAt,
};
const source: Scene = { ...target, id: area.sceneId, name: "Tower", gridSize: 80, gridType: "hex-pointy",
  active: false, annotations: [area] };
const scope = mapCopyScope(member, target)!;
const reference = templateCatalog(scope, [source])[0]!.choices[0]!.source;
const newer = "2026-12-18T01:00:00.000Z";

function context() {
  const current: api.Snapshot = {
    ...snapshot, scenes: [source, target], membershipScope: { campaignId, userId, sessionEpoch: api.getSessionTransportEpoch() }
  };
  return {
    campaignId, currentUserId: userId, selectedScene: target, snapshotRef: { current },
    realtimeSelectionRef: { current: { userId, campaignId, sceneId: target.id } },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("copying a saved area onto a different scene", () => {
  it("never carries source labels, targets, locations, authors, groups or target counts into a placement", () => {
    const chosen = currentTemplate(scope, [source], reference, "gm")!;
    expect(chosen.private).toBe(true);
    expect(JSON.stringify(chosen)).not.toMatch(/private title|secret|hidden-sentry|private-author|1 target|points/);
    expect(templateFields(chosen.brush)).toEqual({ templateShape: "circle", color: area.color, templateDamageFormula: "3d6+2",
      templateDamageType: "cold", templateSaveAbility: "wisdom", templateSaveDc: 15 });
    expect(aimArea(target, chosen.brush, [{ x: 200, y: 200 }])).toMatchObject({ radius: 120 });
  });

  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("keeps a 15-foot reach on %s", (gridType) => {
    const map = { ...target, gridType, gridSize: 51 };
    const brush = templateCatalog(mapCopyScope(member, map)!, [source])[0]!.choices[0]!.brush;
    expect(brush.distance).toBe("15");
    expect(aimArea(map, brush, [{ x: 400, y: 300 }]).radius).toBe(153);
  });

  it("keeps pixels between gridless maps and requires fresh sizing whenever units change", () => {
    const free = { ...target, gridType: "gridless" as const };
    const freeSource = { ...source, gridType: "gridless" as const };
    const pixel = templateCatalog(mapCopyScope(member, free)!, [freeSource])[0]!.choices[0]!;
    expect(pixel).toMatchObject({ unitsChanged: false, brush: { distance: "240", snap: false } });
    for (const [map, from] of [[free, source], [target, freeSource]] as const) {
      const copy = templateCatalog(mapCopyScope(member, map)!, [from])[0]!.choices[0]!;
      expect(copy).toMatchObject({ unitsChanged: true, brush: { distance: "", snap: false } });
      expect(aimArea(map, copy.brush, [{ x: 100, y: 100 }, { x: 160, y: 100 }]).radius).toBe(60);
    }
  });

  it("lists only durable readable templates on this seat's other campaign maps", () => {
    const otherSeat = mapCopyScope({ ...member, role: "assistant_gm" }, target)!;
    expect(mapCopyScope({ ...member, role: "player" }, target)).toBeUndefined();
    expect(mapCopyScope({ ...member, id: "" }, target)).toBeUndefined();
    expect(mapCopyScope({ ...member, userId: "other" }, target)).toBeUndefined();
    expect(mapCopyScope({ ...member, permissions: ["scene.read"] }, target)).toBeUndefined();
    expect(templateCatalog(otherSeat, [source])).toEqual([]);
    const shared = { ...area, visibility: "public" as const };
    const mixed = { ...source, annotations: [shared, { ...area, id: "secret" }, { ...shared, id: "live", expiresAt: newer },
      { ...shared, id: "other", sceneId: "other" }, { ...shared, id: "foreign", kind: "drawing" as const },
      { ...shared, id: "malformed", templateDamageFormula: "/msg secret" }] };
    const choices = templateCatalog(otherSeat, [target, { ...source, campaignId: "elsewhere" }, mixed]);
    expect(choices).toHaveLength(1);
    expect(choices[0]!.choices).toHaveLength(1);
    const ref = choices[0]!.choices[0]!.source;
    expect(currentTemplate(otherSeat, [mixed], ref, "gm")).toBeUndefined();
    expect(currentTemplate(otherSeat, [], ref, "public")).toBeUndefined();
    expect(currentTemplate(otherSeat, [mixed], ref, "public")?.source.areaId).toBe(shared.id);
  });

  it("rejects revision, access, destination grid or identity changes even when IDs remain the same", async () => {
    const request = vi.spyOn(api, "apiGet").mockResolvedValue(source);
    await expect(recheckTemplate(context(), reference, "gm")).resolves.toMatchObject({ private: true });
    for (const change of [
      { ...source, annotations: [] }, { ...source, annotations: [{ ...area, visibility: "public" as const }] },
      { ...source, updatedAt: newer }, { ...source, annotations: [{ ...area, updatedAt: newer }] },
      { ...source, annotations: [{ ...area, templateDamageFormula: "5d6" }] },
    ]) {
      request.mockResolvedValueOnce(change);
      await expect(recheckTemplate(context(), reference, "gm")).rejects.toThrow("no longer available");
    }
    const current = context();
    request.mockClear();
    current.snapshotRef.current.scenes = [{ ...source, annotations: [{ ...area, templateDamageType: "fire" }] }, target];
    await expect(recheckTemplate(current, reference, "gm")).rejects.toThrow();
    current.snapshotRef.current.scenes = [source, { ...target, gridSize: 77 }];
    await expect(recheckTemplate(current, reference, "gm")).rejects.toThrow();
    current.snapshotRef.current.scenes = [source, target];
    current.realtimeSelectionRef.current.userId = "someone-else";
    await expect(recheckTemplate(current, reference, "gm")).rejects.toThrow();
    current.realtimeSelectionRef.current.userId = userId;
    current.snapshotRef.current.members = [{ ...member, updatedAt: newer }];
    await expect(recheckTemplate(current, reference, "gm")).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    current.snapshotRef.current.members = [member];
    request.mockImplementationOnce(async () => {
      current.snapshotRef.current.members = [];
      return source;
    });
    await expect(recheckTemplate(current, reference, "gm")).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
