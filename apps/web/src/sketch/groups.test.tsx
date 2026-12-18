import { annotationGroups, isHexGrid, sceneGridTypes, type SceneAnnotation } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getSessionTransportEpoch } from "../api.js";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { currentMapResult, currentMapSeat } from "../map-tool-session.js";
import { AnnotationGroups, GroupPanel, changeGroup, groupDirections } from "./groups.js";

const revision = "2026-12-07T18:00:00.000Z";
const newer = "2026-12-07T18:00:00.001Z";
const visible = { effects: true, drawings: true, notes: true, measurement: true };

function fixture() {
  const snapshot = createBlankCanvasDemoSnapshot(revision);
  const scene = snapshot.scenes[0]!;
  const mapSeat = snapshot.members[0]!;
  const { campaignId, userId } = mapSeat;
  snapshot.membershipScope = { campaignId, userId, sessionEpoch: getSessionTransportEpoch() };
  const mark: SceneAnnotation = { id: "first", kind: "drawing", sceneId: scene.id, createdByUserId: userId, color: "#00bbee",
    groupLabel: "Trail", points: [{ x: 20, y: 20 }, { x: 90, y: 30 }], createdAt: revision, updatedAt: revision };
  scene.annotations = [mark, { ...mark, id: "second", kind: "template", radius: 70, layer: "effects" },
    { ...mark, id: "private", groupLabel: "Surprise", visibility: "gm" }];
  const options = {
    snapshot, selectedCurrentAnnotations: scene.annotations, mapSeat, currentUserId: userId, hasPermission: () => true,
    applySceneToSnapshot: vi.fn(), setStatus: vi.fn(), reportError: vi.fn(), snapshotRef: { current: snapshot },
    realtimeSelectionRef: { current: { campaignId, userId, sceneId: scene.id } },
  };
  const group = annotationGroups(scene.annotations, true)[0]!;
  const write = vi.fn(async () => ({ ...scene, updatedAt: newer }));
  return { options, snapshot, scene, group, write };
}

describe("map group controls", () => {
  it.each(sceneGridTypes)("offers reversible single-step nudges on a %s map", (gridType) => {
    const { scene } = fixture();
    const moves = groupDirections({ ...scene, gridType });
    expect(new Set(moves.map((move) => move.title)).size).toBe(isHexGrid(gridType) ? 6 : 4);
    for (const { delta } of moves) expect(moves.some((other) => other.delta.x === -delta.x && other.delta.y === -delta.y)).toBe(true);
    if (gridType === "gridless") expect(moves[0]!.delta).toEqual({ x: 10, y: 0 });
  });

  it("sends only the current revision, reviewed IDs and edit in one write", async () => {
    const { options, scene, group, write } = fixture();
    await expect(changeGroup(options, scene, group, { action: "delete" }, write)).resolves.toBe(newer);
    expect(write).toHaveBeenCalledExactlyOnceWith(scene, "/api/v1/scenes/" + scene.id + "/annotations",
      { annotationIds: ["first", "second"], action: "delete", expectedUpdatedAt: revision }, "scene:annotation:group:delete");
    expect(options.applySceneToSnapshot).toHaveBeenCalledTimes(1);
  });

  it("protects the reviewed revision and ignores late receipts for a different editor", async () => {
    const { options, scene, snapshot, group, write } = fixture();
    snapshot.scenes = [{ ...scene, updatedAt: newer }];
    await expect(changeGroup(options, scene, group, { action: "delete" }, write)).rejects.toThrow("changed");
    expect(write).not.toHaveBeenCalled();
    snapshot.scenes = [scene];
    write.mockImplementationOnce(async () => {
      snapshot.members = [{ ...options.mapSeat, role: "player", updatedAt: newer }];
      return { ...scene, updatedAt: newer };
    });
    await expect(changeGroup(options, scene, group, { action: "delete" }, write)).resolves.toBeUndefined();
    expect(options.applySceneToSnapshot).not.toHaveBeenCalled();
    await changeGroup(options, scene, group, { action: "delete" }, write);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("commits the full local group as a single Blank Canvas edit", async () => {
    const { options, scene, group, write } = fixture();
    const localGeometry = { commit: vi.fn(), undo: vi.fn() };
    const marks = await changeGroup({ ...options, localGeometry }, scene, group, { action: "move", delta: { x: 10, y: 0 } }, write);
    expect(localGeometry.commit).toHaveBeenCalledExactlyOnceWith(scene, { annotations: marks });
    expect(marks).toMatchObject([{ points: [{ x: 30 }, { x: 100 }] }, { points: [{ x: 30 }, { x: 100 }] }, { id: "private" }]);
    expect(write).not.toHaveBeenCalled();
  });

  it("ignores responses after losing access to the selected map", async () => {
    const { options, scene, snapshot, group, write } = fixture();
    write.mockImplementationOnce(async () => {
      snapshot.scenes = [];
      return { ...scene, updatedAt: newer };
    });
    await expect(changeGroup(options, scene, group, { action: "delete" }, write)).resolves.toBeUndefined();
    expect(options.applySceneToSnapshot).not.toHaveBeenCalled();
  });

  it("does not put an older update over a newer socket refresh", async () => {
    const { options, snapshot, scene, group, write } = fixture();
    write.mockImplementationOnce(async () => {
      snapshot.scenes = [{ ...scene, updatedAt: "2026-12-07T18:00:01.000Z" }];
      return { ...scene, updatedAt: newer };
    });
    await expect(changeGroup(options, scene, group, { action: "delete" }, write)).resolves.toBeUndefined();
    expect(currentMapSeat(options, scene)).toBe(true);
    expect(currentMapResult(options, scene, "token.reveal")).toBe(false);
    expect(options.applySceneToSnapshot).not.toHaveBeenCalled();
  });

  it("refuses late fog reports and scene data after switching map, role, session or grants", () => {
    const { options, snapshot, scene } = fixture();
    const current = () => currentMapResult(options, scene, "token.reveal");
    const seat = options.mapSeat;
    expect(current()).toBe(true);
    options.realtimeSelectionRef.current.sceneId = "other";
    expect(current()).toBe(false);
    options.realtimeSelectionRef.current.sceneId = scene.id;
    for (const invalid of [{ ...seat, active: false }, { ...seat, id: "reissued" }, { ...seat, updatedAt: newer },
      { ...seat, permissions: seat.permissions.filter((grant) => grant !== "scene.update") }]) {
      options.snapshotRef.current = { ...snapshot, members: [invalid] };
      expect(current()).toBe(false);
    }
    options.snapshotRef.current = { ...snapshot, membershipScope: { ...snapshot.membershipScope!, sessionEpoch: -1 } };
    expect(current()).toBe(false);
    options.snapshotRef.current = snapshot;
    expect(currentMapResult({ ...options, snapshot: { ...snapshot, membershipScope: undefined } }, scene)).toBe(false);
    expect(currentMapResult(options, { ...scene, createdAt: newer })).toBe(false);
    expect(current()).toBe(true);
  });

  it("lists every permitted group but withholds commands on invisible layers", () => {
    const { options, scene, write } = fixture();
    for (let i = 0; i < 6; i++) scene.annotations.push({ ...scene.annotations[0]!, id: "l" + i, groupLabel: "Route " + i });
    const collapsed = renderToStaticMarkup(<GroupPanel scene={scene} options={options} visible={visible} write={write} undo={async () => {}} />);
    expect(collapsed).toContain("<summary>Groups</summary>");
    expect(collapsed).not.toContain("Nudge");
    const html = renderToStaticMarkup(<AnnotationGroups scene={scene} options={{ ...options, hasPermission: (name) => name === "scene.update" }}
      visible={{ ...visible, effects: false }} color="#123456" write={write} undo={async () => {}} />);
    expect(html).toContain("Nudge annotation group Route 5");
    expect(html).not.toContain("Surprise");
    expect(html).not.toContain("Delete annotation group Trail");
    expect(html).toContain("Show all layers");
  });
});
