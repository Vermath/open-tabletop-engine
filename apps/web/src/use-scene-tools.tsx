import { annotationTranslationDelta, createTimestamped, translatedAnnotationPoints, type FogHistoryEntry, type FogMode, type SceneAnnotation, type SceneAnnotationKind, type SceneAnnotationLayer, type SceneTemplateShape, type VisionPoint, type VisionPointSample } from "@open-tabletop/core";
import { Grip, Hand, X } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { apiDelete, apiGet, apiPost, type Snapshot } from "./api.js";
import { templateSpan } from "./projected-grid.js";
import { annotationColor, annotationGroupKey, annotationToolLabel, annotationToolShowsSettings, defaultAnnotationLayer, tokenCenter } from "./scene-canvas.js";
import { formatFogHistoryEntry, formatNumber, formatVisionPointSample, titleCaseLabel } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { useSceneMemory } from "./use-scene-memory.js";
import { InterfaceSurface } from "./interface-surfaces.js";
import { useMovablePanel } from "./movable-panel.js";
import type { ActiveAnnotationTool, AnnotationTool } from "./workspace-types.js";
import { sceneEditCommands, type SceneEditOptions } from "./scene-edit-commands.js";
import { DrawingPalette } from "./sketch/palette.js";
import { useTerrainBrush } from "./terrain/brush.js";
import { sketchPath, type DrawingStyle } from "./sketch/stroke.js";
import type { TableSignals } from "./table-signals.js";
import type { WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

const pingAnnotationTtlSeconds = 5;
const annotationLayers: SceneAnnotationLayer[] = ["measurement", "effects", "drawings", "notes"];
const defaultDrawing: DrawingStyle = { shape: "ink", color: "#f97316", snap: false, label: "", temporary: false };

export function hasUnmodeledMixedDamageType(value: string | undefined): boolean {
  return (value ?? "").split(/[\/,]/).map((part) => part.trim()).filter(Boolean).length > 1;
}

export interface SceneToolOptions extends Omit<SceneEditOptions, "runSharedMutation"> {
  disableMapMemory?: boolean;
  sceneId: string;
  currentUserId: string;
  sketchTable?: TableSignals;
  selectedCurrentAnnotations: SceneAnnotation[];
  snapshot: Pick<Snapshot, "fogPresets">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "runSharedMutation" | "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  closeCalibration(): void;
}

interface AnnotationPanelActions {
  selectedOverlay: { type: "annotation" | "wall" | "light"; id: string } | null;
  setTokenTargets(tokenIds: string[], targeted: boolean): void;
  rollTemplateDamage(annotation: SceneAnnotation): Promise<void>;
  applyTemplateDamage(annotation: SceneAnnotation): Promise<void>;
  resolveTemplateSaves(annotation: SceneAnnotation): Promise<void>;
}

/** Fog, drawing and measurement tools share one active mode, with independent persistent settings. */
export function useSceneTools(options: SceneToolOptions) {
  const mapMemory = useSceneMemory(options);
  const {
    selectedScene, selectedToken, selectedCurrentAnnotations, campaignId, sceneId, currentUserId,
    snapshotRef, snapshot, realtimeSelectionRef, requests, refresh, hasPermission, applySceneToSnapshot,
    setQuietStatus, setStatus, reportError, closeCalibration
  } = options;
  const { runSharedMutation, currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, beginAppendMutation, completeAppendMutation } = requests;
  const objects = sceneEditCommands({
    selectedScene, selectedToken, campaignId, snapshotRef, runSharedMutation, refresh, hasPermission,
    localGeometry: options.localGeometry,
    applySceneToSnapshot, setQuietStatus, setStatus, reportError
  });
  const { postSceneMutation, patchSceneChildMutation, deleteSceneChildMutation } = objects;
  const [fogBrushMode, setFogBrushMode] = useState<FogMode | null>(null);
  const [annotationTool, setAnnotationTool] = useState<AnnotationTool>(null);
  const [annotationPanelOpen, setAnnotationPanelOpen] = useState(false);
  const [layers, setLayers] = useState<Partial<Record<SceneAnnotationKind, SceneAnnotationLayer>>>({});
  const layerKind = annotationTool === "drawing" ? "drawing" : "template";
  const annotationLayer = layers[layerKind] ?? defaultAnnotationLayer(layerKind);
  const [annotationVisibility, setAnnotationVisibility] = useState<"public" | "gm">("public");
  const [visibleAnnotationLayers, setVisibleAnnotationLayers] = useState<Record<SceneAnnotationLayer, boolean>>({ measurement: true, effects: true, drawings: true, notes: true });
  const [annotationGroupLabel, setAnnotationGroupLabel] = useState("Session prep");
  const [drawingStyle, setDrawingStyle] = useState(defaultDrawing);
  const canSave = hasPermission("scene.update");
  const canSketch = Boolean(options.sketchTable);
  const terrain = useTerrainBrush({
    scene: selectedScene, local: options.localGeometry, userId: currentUserId, canSave, objects,
    apply: applySceneToSnapshot, status: setStatus, report: reportError, showSettings: () => setAnnotationPanelOpen(true),
  });
  const ink = canSave ? drawingStyle : { ...drawingStyle, temporary: true };
  const drawing = terrain.active ?? ink;
  const painting = annotationTool === "drawing" && !!terrain.active;
  const temporary = annotationTool === "drawing" && drawing.temporary;
  const annotationGroupColor = drawing.color;
  const changeBrush = (patch: Partial<DrawingStyle>) => setDrawingStyle((current) => ({ ...current, ...patch }));
  useEffect(() => {
    terrain.close();
    setDrawingStyle({ ...defaultDrawing, shape: canSave ? "ink" : "arrow" });
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
  }, [campaignId, currentUserId, sceneId, canSave, canSketch]);
  const [templateShape, setTemplateShape] = useState<SceneTemplateShape>("circle");
  const [templateSaveAbility, setTemplateSaveAbility] = useState("dexterity");
  const [templateSaveDc, setTemplateSaveDc] = useState("");
  const [templateDamageFormula, setTemplateDamageFormula] = useState("");
  const [templateDamageType, setTemplateDamageType] = useState("");
  const [annotationSnapToGrid, setAnnotationSnapToGrid] = useState(true);
  const [fogPresetName, setFogPresetName] = useState("");
  const [fogPresetMode, setFogPresetMode] = useState<"replace" | "append">("replace");
  const [visionSampleX, setVisionSampleX] = useState("");
  const [visionSampleY, setVisionSampleY] = useState("");
  const [toolReport, setToolReport] = useState("");
  const [toolReportTitle, setToolReportTitle] = useState("Fog and vision");
  const fogToolPanel = useMovablePanel({ x: 88, y: 24 }, { width: 320, height: 240 }, { minWidth: 280, minHeight: 160 });
  const annotationToolPanel = useMovablePanel({ x: 88, y: 24 }, { width: 312, height: 480 }, { minWidth: 280, minHeight: 280 });

  async function setFogAtSelection(mode: "hide" | "reveal") {
    if (!selectedScene) return;
    const center = selectedToken ? tokenCenter(selectedToken) : { x: selectedScene.width / 2, y: selectedScene.height / 2 };
    const scene = await postSceneMutation(selectedScene, "/api/v1/scenes/" + selectedScene.id + "/fog", {
      x: center.x,
      y: center.y,
      radius: mode === "reveal" ? 160 : 95,
      mode,
      hidden: false
    }, "scene:fog:" + mode);
    applySceneToSnapshot(scene);
    setQuietStatus(mode === "reveal" ? "Fog updated" : "Fog hidden");
    await refresh();
  }

  async function revealFogPolygon() {
    if (!selectedScene) return;
    const center = selectedToken ? tokenCenter(selectedToken) : { x: selectedScene.width / 2, y: selectedScene.height / 2 };
    const radius = selectedScene.gridSize * 3;
    const scene = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog`, {
      shape: "polygon",
      mode: "reveal",
      points: [
        { x: center.x, y: center.y - radius },
        { x: center.x + radius, y: center.y },
        { x: center.x, y: center.y + radius },
        { x: center.x - radius, y: center.y }
      ]
    }, "scene:fog:polygon");
    applySceneToSnapshot(scene);
    setQuietStatus("Fog polygon revealed");
    await refresh();
  }

  function toggleFogBrush(mode: FogMode) {
    closeCalibration();
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
    setFogBrushMode((current) => {
      const next = current === mode ? null : mode;
      setQuietStatus(next ? `${next === "hide" ? "Hide" : "Reveal"} smooth fog brush active` : "Fog brush inactive");
      return next;
    });
  }

  function setAnnotationLayerVisible(layer: SceneAnnotationLayer, visible: boolean) {
    setVisibleAnnotationLayers((current) => ({ ...current, [layer]: visible }));
    setQuietStatus(`${titleCaseLabel(layer)} annotations ${visible ? "shown" : "hidden"}`);
  }

  function openTerrain() {
    if (!canSave) return;
    closeCalibration();
    setFogBrushMode(null);
    setAnnotationTool("drawing");
    setAnnotationPanelOpen(true);
    terrain.open();
  }

  function toggleAnnotationTool(kind: ActiveAnnotationTool) {
    if (kind === "drawing" && !canSave && !canSketch) return;
    closeCalibration();
    setFogBrushMode(null);
    setToolReport("");
    setToolReportTitle("Fog and vision");
    const reopen = kind === "drawing" && !annotationPanelOpen;
    const next = annotationTool === kind && !reopen ? null : kind;
    if (annotationTool !== "drawing" || next !== "drawing") terrain.close();
    setAnnotationTool(next);
    setAnnotationPanelOpen(Boolean(next && annotationToolShowsSettings(next)));
    setQuietStatus(next ? `${annotationToolLabel(next)} tool active` : "Annotation tool inactive");
  }

  async function createSceneAnnotation(kind: SceneAnnotationKind, points: VisionPoint[], radius?: number) {
    if (!selectedScene || points.length === 0) return;
    if (kind === "drawing") {
      if (terrain.active) return terrain.paint(points);
      if (drawing.shape === "eraser") return;
      if (drawing.shape === "label" && !drawing.label.trim()) {
        setAnnotationPanelOpen(true);
        setStatus("Type a map label before placing it.");
        return;
      }
      points = sketchPath(selectedScene, points, drawing);
      if (drawing.shape !== "label" && !points.some((p) => p.x !== points[0]!.x || p.y !== points[0]!.y)) {
        setStatus("Drag across the map to draw a mark.");
        return;
      }
      if (drawing.temporary) {
        if (options.sketchTable && (selectedScene.active || selectedScene.occupiedLevel)) {
          options.sketchTable.send({ kind: "sketch", points, sceneId: selectedScene.id, color: drawing.color });
        }
        return;
      }
      if (!canSave) return;
    }
    const payload = {
      kind,
      points,
      radius,
      color: kind === "drawing" ? drawing.color : annotationColor(kind),
      label: kind === "drawing" ? drawing.label.trim() || undefined : annotationToolLabel(kind),
      layer: layers[kind] ?? defaultAnnotationLayer(kind),
      visibility: hasPermission("token.reveal") ? annotationVisibility : "public" as const,
      groupLabel: annotationGroupLabel.trim() || undefined,
      templateShape: kind === "template" ? templateShape : undefined,
      templateSaveAbility: kind === "template" && templateSaveAbility !== "none" ? templateSaveAbility : undefined,
      templateSaveDc: kind === "template" && templateSaveDc.trim() ? Number(templateSaveDc) : undefined,
      templateDamageFormula: kind === "template" ? templateDamageFormula.trim() || undefined : undefined,
      templateDamageType: kind === "template" ? templateDamageType.trim() || undefined : undefined,
      // The brush snaps control points only, never generated curves or arrowheads.
      snapToGrid: selectedScene.gridType !== "gridless" && (kind === "ping" || kind === "template") && annotationSnapToGrid,
      expiresInSeconds: kind === "ping" ? pingAnnotationTtlSeconds : undefined
    };
    if (options.localGeometry) {
      if (kind === "ping") return;
      const mark = createTimestamped("anno", { ...payload, sceneId: selectedScene.id, createdByUserId: currentUserId });
      options.localGeometry.commit(selectedScene, { annotations: [...(selectedScene.annotations ?? []), mark] });
      setQuietStatus(`${annotationToolLabel(kind)} added`);
      return;
    }
    const scene = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/annotations`, payload, `scene:annotation:create:${kind}`);
    // Pings render locally the instant they are placed.
    if (kind === "ping") {
      setQuietStatus("Ping sent");
      return;
    }
    applySceneToSnapshot(scene);
    setQuietStatus(`${annotationToolLabel(kind)} added`);
  }

  async function deleteLatestAnnotation() {
    if (!selectedScene) return;
    const annotations = selectedCurrentAnnotations;
    const annotation = annotations.at(-1);
    if (!annotation) {
      setStatus("No annotation to delete");
      return;
    }
    await deleteSceneAnnotation(annotation);
  }

  async function editAnnotationGroup(group: string, action: "delete" | "nudge" | "recolor") {
    if (!selectedScene || !canSave) return;
    const annotations = selectedCurrentAnnotations.filter((annotation) => annotationGroupKey(annotation) === group);
    if (annotations.length === 0) {
      setStatus("No annotations in " + group);
      return;
    }
    const delta = Math.max(1, selectedScene.gridSize || 25);
    const patchFor = (annotation: SceneAnnotation) => action === "nudge"
      ? { points: translatedAnnotationPoints(selectedScene, annotation.points, { x: delta, y: 0 }, annotation.snapToGrid) }
      : { color: annotationGroupColor };
    let scene = selectedScene;
    if (options.localGeometry) {
      const ids = new Set(annotations.map(({ id }) => id));
      options.localGeometry.commit(scene, { annotations: (scene.annotations ?? []).flatMap((mark) => {
        if (!ids.has(mark.id)) return [mark];
        return action === "delete" ? [] : [{ ...mark, ...patchFor(mark) }];
      }) });
    } else for (const annotation of annotations) {
      const path = "/api/v1/scenes/" + selectedScene.id + "/annotations/" + annotation.id;
      const scope = "scene:annotation:" + action + ":" + annotation.id;
      if (action === "delete") {
        scene = await deleteSceneChildMutation(scene, path, scope);
      } else {
        scene = await patchSceneChildMutation(scene, path, patchFor(annotation), scope);
      }
      applySceneToSnapshot(scene);
    }
    const verb = { delete: "Deleted", nudge: "Moved", recolor: "Recolored" }[action];
    setStatus(verb + " " + annotations.length + " annotations in " + group);
  }

  async function editMark(annotation: SceneAnnotation, action: "visibility" | "move" | "delete", patch?: Partial<SceneAnnotation>) {
    if (!selectedScene || annotation.sceneId !== selectedScene.id || !canSave) return;
    if (options.localGeometry) {
      options.localGeometry.commit(selectedScene, { annotations: (selectedScene.annotations ?? []).flatMap((mark) =>
        mark.id !== annotation.id ? [mark] : patch ? [{ ...mark, ...patch }] : []) });
      return;
    }
    const path = `/api/v1/scenes/${selectedScene.id}/annotations/${annotation.id}`;
    const scope = `scene:annotation:${action}:${annotation.id}`;
    applySceneToSnapshot(await (patch
      ? patchSceneChildMutation(selectedScene, path, patch, scope)
      : deleteSceneChildMutation(selectedScene, path, scope)));
  }

  async function setSceneAnnotationVisibility(annotation: SceneAnnotation, visibility: "public" | "gm") {
    if (!selectedScene || !hasPermission("token.reveal")) return;
    await editMark(annotation, "visibility", { visibility });
    setStatus(`${annotationToolLabel(annotation.kind)} is now visible to ${visibility === "gm" ? "the GM only" : "everyone at the table"}`);
  }

  async function deleteSceneAnnotation(annotation: SceneAnnotation) {
    if (!selectedScene) return;
    await editMark(annotation, "delete");
    setQuietStatus(`${annotationToolLabel(annotation.kind)} deleted`);
  }

  async function moveSceneAnnotation(annotation: SceneAnnotation, points: VisionPoint[]) {
    if (!selectedScene || points.length === 0) return;
    const patch: { points: VisionPoint[]; radius?: number } = { points };
    if (annotation.kind === "template" && points.length >= 2 && !annotationTranslationDelta(annotation.points, points)) {
      patch.radius = templateSpan(selectedScene, annotation.templateShape, points[0]!, points[1]!);
    }
    await editMark(annotation, "move", patch);
    setQuietStatus(`Moved ${annotationToolLabel(annotation.kind)} annotation`);
  }

  async function paintFogStroke(mode: FogMode, points: VisionPoint[]) {
    if (!selectedScene || points.length === 0) return;
    applySceneToSnapshot(await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog`, {
      shape: "brush",
      mode,
      brushRadius: Math.max(28, Math.min(110, selectedScene.gridSize * 1.35)),
      points
    }, `scene:fog:brush:${mode}`));
    setQuietStatus(`${mode === "hide" ? "Hide" : "Reveal"} fog brush applied`);
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function undoFog() {
    if (!selectedScene) return;
    applySceneToSnapshot(await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog/undo`, {}, "scene:fog:undo"));
    setStatus("Fog change undone");
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function undoSceneEdit() {
    if (!selectedScene) return;
    if (options.localGeometry) { options.localGeometry.undo(selectedScene); return; }
    applySceneToSnapshot(await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/undo`, {}, "scene:undo"));
    setStatus("Scene edit undone");
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  function closeFogToolPanel() {
    setToolReport("");
    setToolReportTitle("Fog and vision");
    setFogBrushMode(null);
    setQuietStatus("Fog tools closed");
  }

  async function showFogHistory() {
    if (!selectedScene) return;
    setAnnotationPanelOpen(false);
    setAnnotationTool(null);
    const history = await apiGet<FogHistoryEntry[]>(`/api/v1/scenes/${selectedScene.id}/fog/history`);
    const recent = history.slice(-8).reverse();
    setToolReportTitle("Fog history");
    setToolReport(recent.length ? recent.map(formatFogHistoryEntry).join("\n") : "No fog history for this scene.");
    setStatus("Fog history loaded");
  }

  async function sampleVisionPoint() {
    if (!selectedScene) return;
    setAnnotationPanelOpen(false);
    setAnnotationTool(null);
    const fallbackPoint = selectedToken ? tokenCenter(selectedToken) : { x: selectedScene.width / 2, y: selectedScene.height / 2 };
    const point = {
      x: visionSampleX.trim() ? Number(visionSampleX) : fallbackPoint.x,
      y: visionSampleY.trim() ? Number(visionSampleY) : fallbackPoint.y
    };
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 || point.x > selectedScene.width || point.y > selectedScene.height) {
      setToolReportTitle("Vision sample");
      setToolReport(`Point must be inside 0,0 to ${selectedScene.width},${selectedScene.height}.`);
      return;
    }
    const sample = await apiGet<VisionPointSample>(`/api/v1/scenes/${selectedScene.id}/vision/sample?x=${Math.round(point.x)}&y=${Math.round(point.y)}`);
    setToolReportTitle("Vision sample");
    setToolReport(formatVisionPointSample(sample));
    setStatus("Vision sample loaded");
  }

  async function saveFogPreset() {
    if (!selectedScene) return;
    const request = currentWorkspaceRequestIdentity();
    const submittedName = fogPresetName;
    const name = submittedName.trim() || `${selectedScene.name} fog preset`;
    const payload = {
      name,
      sceneId: selectedScene.id,
      expectedSceneUpdatedAt: (snapshotRef.current.scenes.find((scene) => scene.id === selectedScene.id) ?? selectedScene).updatedAt
    };
    const attemptScope = `fog-preset:${selectedScene.id}`;
    const attempt = beginAppendMutation(attemptScope, payload);
    await apiPost(`/api/v1/campaigns/${request.campaignId}/fog-presets`, payload, { idempotencyKey: attempt.idempotencyKey });
    completeAppendMutation(attemptScope, attempt);
    if (!workspaceIdentityIsCurrent(request)) return;
    setFogPresetName((current) => current === submittedName ? "" : current);
    setStatus("Fog preset saved");
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId);
  }

  async function applyFogPreset() {
    if (!selectedScene) return;
    const preset = snapshot.fogPresets[0];
    if (!preset) return;
    const scene = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog/apply-preset`, {
      presetId: preset.id,
      mode: fogPresetMode
    }, `scene:fog:preset:${preset.id}`);
    applySceneToSnapshot(scene);
    setStatus(`${fogPresetMode === "append" ? "Appended" : "Applied"} ${preset.name}`);
    await refresh();
  }

  async function deleteFogPreset() {
    const preset = snapshot.fogPresets[0];
    if (!preset) return;
    const latest = snapshotRef.current.fogPresets.find((candidate) => candidate.id === preset.id) ?? preset;
    await runSharedMutation(() => apiDelete(`/api/v1/campaigns/${campaignId}/fog-presets/${preset.id}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, {
      idempotencyKey: sharedMutationIdempotencyKey(`fog-preset:delete:${preset.id}`, latest.updatedAt, {})
    }));
    setStatus(`Deleted ${preset.name}`);
    await refresh();
  }

  function renderFogPanel() {
    return <>
      {mapMemory.dialog}
      <InterfaceSurface key={`fog:${campaignId}:${currentUserId}:${sceneId}`} open={Boolean(fogBrushMode || toolReport)} render={(closing) => (
        <section className="table-tool-panel movable-panel" data-interface-exit={closing || undefined} inert={closing} aria-label="Fog and vision tools" style={fogToolPanel.style} {...fogToolPanel.panelProps}>
          <header className="floating-panel-header table-tool-panel-header" title="Drag panel" {...fogToolPanel.dragHandleProps}>
            <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
            <div>
              <strong>{toolReport ? toolReportTitle : "Fog tools"}</strong>
              <span>{toolReport ? "Report output" : fogBrushMode ? `${titleCaseLabel(fogBrushMode)} brush active` : "Presets and vision samples"}</span>
            </div>
            <button className="icon-button" type="button" aria-label="Close fog and vision panel" title="Close" onClick={closeFogToolPanel}>
              <X size={15} />
            </button>
          </header>
          {mapMemory.open && <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={mapMemory.open}>Map memory</button>}
          <input aria-label="Fog preset name" value={fogPresetName} placeholder="Preset name" onChange={(event) => setFogPresetName(event.target.value)} />
          <select aria-label="Fog preset mode" value={fogPresetMode} onChange={(event) => setFogPresetMode(event.target.value as "replace" | "append")}>
            <option value="replace">Replace</option>
            <option value="append">Append</option>
          </select>
          <input aria-label="Vision sample x" value={visionSampleX} placeholder="X" onChange={(event) => setVisionSampleX(event.target.value)} />
          <input aria-label="Vision sample y" value={visionSampleY} placeholder="Y" onChange={(event) => setVisionSampleY(event.target.value)} />
          {toolReport && <pre>{toolReport}</pre>}
          <button className="floating-panel-resize-handle" type="button" aria-label="Resize fog and vision panel" title="Resize panel" {...fogToolPanel.resizeHandleProps}>
            <Grip size={13} aria-hidden="true" />
          </button>
        </section>
      )} />
    </>;
  }

  function renderAnnotationPanel(actions: AnnotationPanelActions) {
    const { selectedOverlay, setTokenTargets, rollTemplateDamage, applyTemplateDamage, resolveTemplateSaves } = actions;
    return (
      <InterfaceSurface key={`annotations:${campaignId}:${currentUserId}:${sceneId}`} open={Boolean(annotationPanelOpen && !fogBrushMode && annotationTool && annotationToolShowsSettings(annotationTool))} render={(closing) => {
        const sceneAnnotationHistory = [...(selectedScene?.annotationHistory ?? [])].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
        const annotationLayerCounts = selectedCurrentAnnotations.reduce<Record<string, number>>((counts, annotation) => {
          const layer = annotation.layer ?? defaultAnnotationLayer(annotation.kind);
          counts[layer] = (counts[layer] ?? 0) + 1;
          return counts;
        }, {});
        const annotationGroupCounts = selectedCurrentAnnotations.reduce<Record<string, number>>((counts, annotation) => {
          const group = annotationGroupKey(annotation);
          counts[group] = (counts[group] ?? 0) + 1;
          return counts;
        }, {});
        const latestAreaTemplate = [...selectedCurrentAnnotations].reverse().find((annotation) => annotation.kind === "template");
        const latestAreaTemplateHasMixedDamage = hasUnmodeledMixedDamageType(latestAreaTemplate?.templateDamageType);
        return (
          <section className="table-tool-panel annotation-panel movable-panel" data-interface-exit={closing || undefined} inert={closing} aria-label="Annotation layers and history" style={annotationToolPanel.style} {...annotationToolPanel.panelProps}>
            <header className="annotation-panel-header floating-panel-header" title="Drag panel" {...annotationToolPanel.dragHandleProps}>
              <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
              <div>
                <strong>{painting ? "Paint terrain" : temporary ? "Party sketch" : "Annotations"}</strong>
                <span>{painting ? "Difficult ground" : temporary ? "Live only" : annotationTool ? annotationToolLabel(annotationTool) + " settings" : ""}</span>
              </div>
              <button className="icon-button" type="button" aria-label="Close annotation settings" onClick={() => setAnnotationPanelOpen(false)}>
                <X size={15} />
              </button>
            </header>
            {annotationTool === "drawing" && <DrawingPalette style={ink} terrain={terrain} canSave={canSave} table={options.sketchTable}
              grid={selectedScene?.gridType !== "gridless"} onChange={changeBrush} />}
            {!temporary && !painting && <>
            <div className="annotation-panel-grid">
              <select aria-label="Annotation layer" value={annotationLayer} onChange={(event) => setLayers({ ...layers, [layerKind]: event.target.value as SceneAnnotationLayer })}>
                <option value="measurement">Measurement</option>
                <option value="effects">Effects</option>
                <option value="drawings">Drawings</option>
                <option value="notes">Notes</option>
              </select>
              {hasPermission("token.reveal") && <label>Visible to <select aria-label="Annotation visibility" value={annotationVisibility} onChange={(event) => setAnnotationVisibility(event.target.value as "public" | "gm")}><option value="public">Everyone at the table</option><option value="gm">GM only</option></select></label>}
              <input aria-label="Annotation group label" value={annotationGroupLabel} placeholder="Group label" onChange={(event) => setAnnotationGroupLabel(event.target.value)} />
              {annotationTool === "template" && <>
              <input aria-label="Annotation group color" type="color" value={annotationGroupColor} onChange={(event) => changeBrush({ color: event.target.value })} />
              <select aria-label="Template shape" value={templateShape} onChange={(event) => setTemplateShape(event.target.value as SceneTemplateShape)}>
                <option value="circle">Circle</option>
                <option value="line">Line</option>
                <option value="cone">Cone</option>
              </select>
              <select aria-label="Template save ability" value={templateSaveAbility} onChange={(event) => setTemplateSaveAbility(event.target.value)}>
                <option value="none">No save</option>
                <option value="strength">Strength</option>
                <option value="dexterity">Dexterity</option>
                <option value="constitution">Constitution</option>
                <option value="intelligence">Intelligence</option>
                <option value="wisdom">Wisdom</option>
                <option value="charisma">Charisma</option>
              </select>
              <input aria-label="Template save DC" type="number" min={1} max={40} value={templateSaveDc} placeholder="DC" onChange={(event) => setTemplateSaveDc(event.target.value)} />
              <input aria-label="Template damage formula" value={templateDamageFormula} placeholder="Damage" onChange={(event) => setTemplateDamageFormula(event.target.value)} />
              <input aria-label="Template damage type" value={templateDamageType} placeholder="Type" onChange={(event) => setTemplateDamageType(event.target.value)} />
              {selectedScene?.gridType !== "gridless" ? <label className="inline-check">
                <input type="checkbox" checked={annotationSnapToGrid} onChange={(event) => setAnnotationSnapToGrid(event.target.checked)} />
                <span>Snap templates to grid</span>
              </label> : <p className="account-summary">Gridless scene: template snapping and distance automation are off.</p>}
              </>}
            </div>
            {hasPermission("token.reveal") && selectedOverlay?.type === "annotation" && selectedCurrentAnnotations.filter((annotation) => annotation.id === selectedOverlay.id).map((annotation) => (
              <label key={annotation.id}>Selected {annotationToolLabel(annotation.kind)} visible to
                <select aria-label="Selected annotation visibility" value={annotation.visibility ?? "public"} onChange={(event) => setSceneAnnotationVisibility(annotation, event.target.value as "public" | "gm").catch((error) => reportError(error))}>
                  <option value="public">Everyone at the table</option>
                  <option value="gm">GM only</option>
                </select>
              </label>
            ))}
            {hasUnmodeledMixedDamageType(templateDamageType) && <p className="admin-status" role="alert">Area templates automate one damage type. Add this template, roll the total, then use Reviewed typed damage for each mixed component.</p>}
            <details className="annotation-panel-section">
              <summary>Layer visibility</summary>
              <div className="asset-pressure-list" role="group" aria-label="Annotation layer visibility">
                {annotationLayers.map((layer) => (
                  <label className="inline-check" key={layer}>
                    <input type="checkbox" checked={visibleAnnotationLayers[layer]} onChange={(event) => setAnnotationLayerVisible(layer, event.target.checked)} />
                    <span>Show {titleCaseLabel(layer)} annotations</span>
                  </label>
                ))}
              </div>
              <div className="asset-pressure-list" role="region" aria-label="Annotation layer summary">
                {Object.keys(annotationLayerCounts).length === 0 ? (
                  <span className="panel-empty">No annotations yet</span>
                ) : (
                  Object.entries(annotationLayerCounts).map(([layer, count]) => (
                    <div className="operator-row tool-call-row" key={layer}>
                      <span>{titleCaseLabel(layer)}</span>
                      <strong>{formatNumber(count)}</strong>
                    </div>
                  ))
                )}
              </div>
            </details>
            <details className="annotation-panel-section">
              <summary>Groups</summary>
              <div className="asset-pressure-list" role="region" aria-label="Annotation group summary">
                {Object.entries(annotationGroupCounts).slice(0, 4).map(([group, count]) => (
                  <div className="operator-row tool-call-row" key={group}>
                    <span>{group}</span>
                    <strong>{formatNumber(count)}</strong>
                    <button className="ghost-button" type="button" aria-label={`Nudge annotation group ${group}`} disabled={!hasPermission("scene.update")} onClick={() => editAnnotationGroup(group, "nudge").catch((error) => reportError(error))}>
                      Nudge group
                    </button>
                    <button className="ghost-button" type="button" aria-label={`Recolor annotation group ${group}`} disabled={!hasPermission("scene.update")} onClick={() => editAnnotationGroup(group, "recolor").catch((error) => reportError(error))}>
                      Recolor group
                    </button>
                    <button className="ghost-button" type="button" aria-label={`Delete annotation group ${group}`} disabled={!hasPermission("scene.update")} onClick={() => editAnnotationGroup(group, "delete").catch((error) => reportError(error))}>
                      Delete group
                    </button>
                  </div>
                ))}
              </div>
            </details>
            <details className="annotation-panel-section">
              <summary>History</summary>
              <div className="asset-pressure-list" role="region" aria-label="Annotation history">
                {sceneAnnotationHistory.length === 0 ? (
                  <span className="panel-empty">No annotation history yet</span>
                ) : (
                  sceneAnnotationHistory.slice(0, 3).map((entry) => (
                    <div className="operator-row tool-call-row" key={entry.id}>
                      <span>{titleCaseLabel(entry.action)} {annotationToolLabel(entry.kind)}{entry.visibility === "gm" ? " · GM only" : ""}</span>
                      <strong>{entry.groupLabel ?? entry.groupId ?? titleCaseLabel(entry.layer ?? defaultAnnotationLayer(entry.kind))}</strong>
                    </div>
                  ))
                )}
              </div>
            </details>
            {(annotationTool === "template" || latestAreaTemplate) && <details className="annotation-panel-section" open={annotationTool === "template" && Boolean(latestAreaTemplate)}>
              <summary>Area template</summary>
              <div className="asset-pressure-list" role="region" aria-label="Area template automation">
                {latestAreaTemplate ? (
                  <div className="operator-row tool-call-row">
                    <span>{latestAreaTemplate.snapToGrid ? "Snapped" : "Free"} {titleCaseLabel(latestAreaTemplate.templateShape ?? "circle")} template</span>
                    <strong>{formatNumber(latestAreaTemplate.affectedTokenIds?.length ?? 0)} affected - {latestAreaTemplate.rulesSystemId ?? "generic"}</strong>
                  </div>
                ) : (
                  <span className="panel-empty">No area template automation yet</span>
                )}
                {latestAreaTemplate?.effectHint && <p className="account-summary">{latestAreaTemplate.effectHint}</p>}
                {latestAreaTemplateHasMixedDamage && <p className="admin-status" role="alert">This template has an unmodeled mixed-damage rider. Rolling is available, but automatic apply is blocked so components are not flattened; use Reviewed typed damage.</p>}
                {latestAreaTemplate ? (
                  <div className="button-row">
                    <button className="ghost-button" type="button" onClick={() => setTokenTargets(latestAreaTemplate.affectedTokenIds ?? [], true)}>
                      Target affected
                    </button>
                    <button className="ghost-button" type="button" disabled={!latestAreaTemplate.templateDamageFormula} onClick={() => rollTemplateDamage(latestAreaTemplate).catch((error) => reportError(error))}>
                      Roll damage
                    </button>
                    <button className="ghost-button" type="button" disabled={!latestAreaTemplate.templateDamageFormula || latestAreaTemplateHasMixedDamage || (latestAreaTemplate.affectedTokenIds?.length ?? 0) === 0 || (!hasPermission("actor.update") && !hasPermission("token.update"))} onClick={() => applyTemplateDamage(latestAreaTemplate).catch((error) => reportError(error))}>
                      Apply damage
                    </button>
                    <button className="ghost-button" type="button" disabled={!latestAreaTemplate.templateDamageFormula || latestAreaTemplateHasMixedDamage || !latestAreaTemplate.templateSaveDc || !latestAreaTemplate.templateSaveAbility || latestAreaTemplate.templateSaveAbility === "none" || (latestAreaTemplate.affectedTokenIds?.length ?? 0) === 0 || (!hasPermission("actor.update") && !hasPermission("token.update"))} onClick={() => resolveTemplateSaves(latestAreaTemplate).catch((error) => reportError(error))}>
                      Resolve saves
                    </button>
                  </div>
                ) : null}
              </div>
            </details>}
            </>}
            <button className="floating-panel-resize-handle" type="button" aria-label="Resize annotation panel" title="Resize panel" {...annotationToolPanel.resizeHandleProps}>
              <Grip size={13} aria-hidden="true" />
            </button>
          </section>
        );
      }} />
    );
  }

  return {
    objects, fogBrushMode, setFogBrushMode, annotationTool, setAnnotationTool, setAnnotationPanelOpen, drawing, canSketch, openTerrain,
    visibleAnnotationLayers, templateShape, setAnnotationLayerVisible, toggleAnnotationTool, createSceneAnnotation,
    deleteLatestAnnotation, deleteSceneAnnotation, moveSceneAnnotation, toggleFogBrush, paintFogStroke,
    revealFog: () => setFogAtSelection("reveal"), hideFog: () => setFogAtSelection("hide"), revealFogPolygon,
    undoFog, undoSceneEdit, showFogHistory, sampleVisionPoint, saveFogPreset, applyFogPreset, deleteFogPreset,
    renderFogPanel, renderAnnotationPanel, openMapMemory: mapMemory.open
  };
}
