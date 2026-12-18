import {
  annotationGroups, gridMetrics, isHexGrid, planAnnotationGroupEdit, templateTargets,
  type AnnotationGroup, type Scene, type SceneAnnotation, type SceneAnnotationGroupRequest, type SceneAnnotationLayer, type VisionPoint,
} from "@open-tabletop/core";
import { useState } from "react";
import { getSessionTransportEpoch } from "../api.js";
import { defaultAnnotationLayer } from "../board-drawing.js";
import { activeTableSeat } from "../table-seat.js";
import type { SceneToolOptions } from "../use-scene-tools.js";
import "./groups.css";

type Editor = Pick<SceneToolOptions, "mapSeat" | "localGeometry" | "realtimeSelectionRef" | "snapshotRef" | "currentUserId" |
  "selectedCurrentAnnotations" | "reportError" | "setStatus" | "applySceneToSnapshot" | "hasPermission">;
type Write = (scene: Scene, path: string, command: SceneAnnotationGroupRequest, scope: string) => Promise<Scene>;
type Revision = string | SceneAnnotation[];

export function currentMapEditor(options: Editor, scene: Scene) {
  if (options.localGeometry) return true;
  const { campaignId } = scene;
  const { currentUserId, snapshotRef, mapSeat, realtimeSelectionRef } = options;
  const selection = realtimeSelectionRef.current;
  if (!mapSeat || selection.userId !== currentUserId || selection.campaignId !== campaignId || selection.sceneId !== scene.id) return false;
  const now = activeTableSeat(snapshotRef.current, campaignId, currentUserId, getSessionTransportEpoch());
  return now?.id === mapSeat.id && now.createdAt === mapSeat.createdAt && now.role === mapSeat.role && now.updatedAt === mapSeat.updatedAt &&
    now.permissions.includes("scene.update") && now.permissions.includes("token.reveal") === mapSeat.permissions.includes("token.reveal") &&
    snapshotRef.current.scenes.some((map) => map.campaignId === campaignId && map.id === scene.id && map.createdAt === scene.createdAt);
}

export function groupDirections(scene: Scene) {
  const { q, r } = scene.gridType === "gridless" ? { q: { x: 10, y: 0 }, r: { x: 0, y: 10 } } : gridMetrics(scene);
  const axes = [q, r];
  if (isHexGrid(scene.gridType)) axes.push({ x: q.x - r.x, y: q.y - r.y });
  return [...axes, ...axes.map(({ x, y }) => ({ x: -x, y: -y }))].map((delta) => {
    const { x, y } = delta;
    const title = !x ? (y < 0 ? "Up" : "Down") : !y ? (x < 0 ? "Left" : "Right")
      : (y < 0 ? "Up" : "Down") + (x < 0 ? " and left" : " and right");
    return { title, delta };
  });
}

type Edit = { action: "move"; delta: VisionPoint } | { action: "recolor"; color: string } | { action: "delete" };

function ready(options: Editor, scene: Scene) {
  if (!options.hasPermission("scene.update") || !currentMapEditor(options, scene)) return false;
  const latest = options.snapshotRef.current.scenes.find((item) => item.id === scene.id);
  if (latest?.updatedAt !== scene.updatedAt) throw new Error("The map changed. Review the group again.");
  return true;
}

export async function changeGroup(options: Editor, scene: Scene, group: AnnotationGroup, edit: Edit, write: Write): Promise<Revision | undefined> {
  if (!ready(options, scene)) return;
  const input = { ...edit, annotationIds: group.marks.map((mark) => mark.id), expectedUpdatedAt: scene.updatedAt };
  if (options.localGeometry) {
    const plan = planAnnotationGroupEdit(scene, input, options.hasPermission("token.reveal"), new Date().toISOString());
    if ("error" in plan) throw new Error(plan.error === "edge" ? "The group cannot move farther in this direction." : "Review the current group.");
    if (edit.action === "move") for (const mark of plan.edited) {
      if (mark.kind === "template") mark.affectedTokenIds = templateTargets(scene, mark, options.snapshotRef.current.tokens).map(({ id }) => id);
    }
    options.localGeometry.commit(scene, { annotations: plan.annotations });
    return plan.annotations;
  }
  const result = await write(scene, "/api/v1/scenes/" + encodeURIComponent(scene.id) + "/annotations", input, "scene:annotation:group:" + edit.action);
  if (!currentMapEditor(options, scene)) return;
  options.applySceneToSnapshot(result);
  return result.updatedAt;
}

interface Props {
  scene: Scene; options: Editor; visible: Record<SceneAnnotationLayer, boolean>; color?: string; write: Write; undo(): Promise<void>;
}

export function GroupPanel(props: Props) {
  const [opened, setOpened] = useState(false);
  return <details className="annotation-panel-section" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Groups</summary>
    {opened && <AnnotationGroups {...props} />}
  </details>;
}

export function AnnotationGroups({ scene, options, visible, color, write, undo }: Props) {
  const [busy, setBusy] = useState(false);
  const [direction, choose] = useState("");
  const [last, remember] = useState<Revision>();
  const verified = Boolean(options.localGeometry || options.mapSeat);
  const groups = annotationGroups(options.selectedCurrentAnnotations, verified && options.hasPermission("token.reveal"));
  const directions = groupDirections(scene);
  const current = directions.find(({ title }) => title === direction) ?? directions[0]!;
  const canEdit = options.hasPermission("scene.update") && verified;
  const canUndo = last !== undefined && (last === scene.updatedAt || last === scene.annotations);

  async function perform(task: () => Promise<void>) {
    if (!canEdit || busy) return;
    setBusy(true);
    try { await task(); }
    catch (error) { if (currentMapEditor(options, scene)) options.reportError(error); }
    finally { setBusy(false); }
  }

  function edit(group: AnnotationGroup, change: Edit) {
    void perform(async () => {
      const result = await changeGroup(options, scene, group, change, write);
      if (!result) return;
      remember(result);
      const verb = { move: "Moved", delete: "Deleted", recolor: "Recolored" }[change.action];
      const count = group.marks.length;
      const detail = group.private ? " · GM only" : group.label ? " in " + group.label : "";
      options.setStatus(verb + " " + count + (count === 1 ? " annotation" : " annotations") + detail);
    });
  }

  return (
    <div className="asset-pressure-list annotation-groups" role="region" aria-label="Annotation group summary" aria-busy={busy}>
      {canEdit && canUndo && <button className="ghost-button" type="button" disabled={busy} onClick={() => void perform(async () => {
        if (ready(options, scene)) { await undo(); remember(undefined); }
      })}>Undo group edit</button>}
      {!groups.length && <span className="panel-empty">No groups on this map</span>}
      {canEdit && groups.length > 0 && <label>Nudge {scene.gridType === "gridless" ? "10 px" : "one step"}
        <select aria-label="Nudge direction" value={current.title} disabled={busy} onChange={(event) => choose(event.target.value)}>
          {directions.map(({ title }) => <option key={title}>{title}</option>)}
        </select>
      </label>}
      {groups.map((group) => {
        const label = (group.label === "Ungrouped" ? "“Ungrouped”" : group.label ?? "Ungrouped") + (group.private ? " · GM only" : "");
        const hidden = group.marks.some((mark) => !visible[mark.layer ?? defaultAnnotationLayer(mark.kind)]);
        return <div className="annotation-group" key={group.key}>
          <strong>{label} · {group.marks.length}</strong>
          {canEdit && (hidden ? <small>Show all layers in this group to edit it.</small> : <div>
            <button className="ghost-button" type="button" disabled={busy} aria-label={"Nudge annotation group " + label}
              onClick={() => edit(group, { action: "move", delta: current.delta })}>Nudge</button>
            <button className="ghost-button" type="button" disabled={busy || !color} aria-label={"Recolor annotation group " + label}
              onClick={() => color && edit(group, { action: "recolor", color })}>Recolor</button>
            <button className="ghost-button" type="button" disabled={busy} aria-label={"Delete annotation group " + label}
              onClick={() => edit(group, { action: "delete" })}>Delete</button>
          </div>)}
        </div>;
      })}
    </div>
  );
}
