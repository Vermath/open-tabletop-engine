import { annotationTranslationDelta, createTimestamped, normalizeAnnotationRadius, templateTargets, tokenCenter, type FogHistoryEntry, type FogMode, type Scene, type SceneAnnotation, type SceneAnnotationKind, type SceneAnnotationLayer, type VisionPoint, type VisionPointSample } from "@open-tabletop/core";
import { Grip, Hand, X } from "lucide-react";
import { lazy, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { apiGet, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { DeferredPanel, deferredPanelImporters } from "./deferred-panels.js";
import { useMapToolPreferences } from "./map-tool-preferences.js";
import { devicePreferenceKeyForSeat } from "./table-seat.js";
import { pingAnnotationTtlSeconds } from "./annotation-expiry.js";
import { annotationColor, annotationToolLabel, annotationToolShowsSettings, defaultAnnotationLayer } from "./board-drawing.js";
import { formatFogHistoryEntry, formatVisionPointSample, titleCaseLabel } from "./sheet-format.js";
import { useSceneMemory } from "./use-scene-memory.js";
import { InterfaceSurface } from "./interface-surfaces.js";
import { useMovablePanel } from "./movable-panel.js";
import type { ActiveAnnotationTool, AnnotationTool } from "./workspace-types.js";
import { sceneEditCommands, type SceneEditOptions } from "./scene-edit-commands.js";
import { currentMapResult, currentMapSeat } from "./map-tool-session.js";
import { useTerrainBrush } from "./terrain/brush.js";
import { aimArea, templateFields } from "./templates/aim.js";
import type { AnnotationPanelActions } from "./annotation-settings.js";
import { useTemplateCopy } from "./templates/copy.js";
import type { Reviewer } from "./line-of-fire/control.js";
import { sketchPath, textOnlyDrawing } from "./sketch/stroke.js";
import type { TableSignals } from "./table-signals.js";
import type { WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";
import { t } from "./i18n.js";

const FogPresets = lazy(deferredPanelImporters.fogPresets);
const AnnotationSettings = lazy(deferredPanelImporters.annotationSettings);

export { hasUnmodeledMixedDamageType } from "./templates/aim.js";

export interface SceneToolOptions extends Omit<SceneEditOptions, "runSharedMutation"> {
  mapSeat?: CampaignMemberInfo;
  disableMapMemory?: boolean;
  reviewer?: Reviewer;
  sceneId: string;
  currentUserId: string;
  sketchTable?: TableSignals;
  selectedCurrentAnnotations: SceneAnnotation[];
  snapshot: Pick<Snapshot, "fogPresets" | "tokens" | "scenes" | "membershipScope">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "runSharedMutation" | "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  closeCalibration(): void;
}

/** Fog, drawing and measurement tools share one active mode, with independent persistent settings. */
export function useSceneTools(options: SceneToolOptions) {
  const mapMemory = useSceneMemory(options);
  const {
    selectedScene, selectedToken, selectedCurrentAnnotations, campaignId, sceneId, currentUserId,
    snapshotRef, snapshot, realtimeSelectionRef, requests, refresh, hasPermission,
    setQuietStatus, setStatus, reportError, closeCalibration
  } = options;
  function applySceneToSnapshot(scene: Scene) {
    if (!currentMapResult(options, scene)) return false;
    options.applySceneToSnapshot(scene);
    return true;
  }
  const { runSharedMutation } = requests;
  const objects = sceneEditCommands({
    selectedScene, selectedToken, campaignId, snapshotRef, runSharedMutation, refresh, hasPermission,
    localGeometry: options.localGeometry,
    applySceneToSnapshot, setQuietStatus, setStatus, reportError
  });
  const { postSceneMutation, patchSceneChildMutation, deleteSceneChildMutation } = objects;
  const [fogBrushMode, setFogBrushMode] = useState<FogMode | null>(null);
  const [annotationTool, setAnnotationTool] = useState<AnnotationTool>(null);
  const [annotationPanelOpen, setAnnotationPanelOpen] = useState(false);
  const canSave = hasPermission("scene.update");
  const canSketch = Boolean(options.sketchTable);
  const toolScope = JSON.stringify([campaignId, currentUserId, sceneId, selectedScene?.createdAt, canSave, canSketch,
    snapshot.membershipScope?.sessionEpoch, options.mapSeat?.permissions, options.mapSeat?.id,
    options.mapSeat?.role, options.mapSeat?.createdAt, options.mapSeat?.updatedAt]);
  const [activeScope, setActiveScope] = useState(toolScope);
  const preferences = useMapToolPreferences(options.mapSeat, selectedScene, canSave, canSketch);
  const { layers, annotationVisibility, visibleAnnotationLayers, setVisibleAnnotationLayers, drawingStyle } = preferences;
  const copy = useTemplateCopy(options, annotationTool === "template" && canSave && !options.localGeometry && !options.disableMapMemory,
    () => setAnnotationTool(null));
  const templateBrush = copy.current?.brush ?? preferences.templateBrush;
  const [annotationGroupLabel, setAnnotationGroupLabel] = useState("Session prep");
  const terrain = useTerrainBrush({
    preferenceKey: devicePreferenceKeyForSeat("terrain-brush", options.mapSeat),
    scene: selectedScene, local: options.localGeometry, userId: currentUserId, canSave, objects,
    apply: applySceneToSnapshot, status: setStatus, report: reportError, showSettings: () => setAnnotationPanelOpen(true),
  });
  const ink = canSave ? drawingStyle : { ...drawingStyle, temporary: true };
  const drawing = terrain.active ?? ink;
  const painting = annotationTool === "drawing" && !!terrain.active;
  const terrainLauncher = useRef<HTMLButtonElement | null>(null);
  const annotationClose = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!annotationPanelOpen || !painting) terrainLauncher.current = null;
    else if (terrainLauncher.current) annotationClose.current?.focus({ preventScroll: true });
  }, [annotationPanelOpen, painting]);
  const temporary = annotationTool === "drawing" && drawing.temporary;
  const annotationGroupColor = annotationTool === "template" ? templateBrush.color : drawing.color;
  useLayoutEffect(() => {
    setActiveScope(toolScope);
    terrain.close();
    setAnnotationGroupLabel("Session prep");
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
    setFogBrushMode(null);
    setToolReport("");
    setToolReportTitle("Fog and vision");
    setVisionSampleX("");
    setVisionSampleY("");
  }, [toolScope]);
  const [presetDialog, setPresetDialog] = useState<string>();
  const presetScope = options.mapSeat && selectedScene && !options.localGeometry && !options.disableMapMemory && hasPermission("token.reveal")
    ? toolScope
    : undefined;
  useEffect(() => { setPresetDialog(undefined); }, [presetScope]);
  const openFogPresets = presetScope ? () => setPresetDialog(presetScope) : undefined;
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
    if (!applySceneToSnapshot(scene)) return;
    setQuietStatus(mode === "reveal" ? t("Fog updated") : t("Fog hidden"));
    await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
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
    if (!applySceneToSnapshot(scene)) return;
    setQuietStatus(t("Fog polygon revealed"));
    await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  function toggleFogBrush(mode: FogMode) {
    closeCalibration();
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
    setFogBrushMode((current) => {
      const next = current === mode ? null : mode;
      setQuietStatus(next ? `${next === "hide" ? "Hide" : "Reveal"} smooth fog brush active` : t("Fog brush inactive"));
      return next;
    });
  }

  function setAnnotationLayerVisible(layer: SceneAnnotationLayer, visible: boolean) {
    setVisibleAnnotationLayers((current) => ({ ...current, [layer]: visible }));
    setQuietStatus(`${titleCaseLabel(layer)} annotations ${visible ? "shown" : "hidden"}`);
  }

  function openTerrain(launcher: HTMLButtonElement | null) {
    if (!canSave) return;
    // Paint terrain disappears when Layers collapses. Its toggle stays mounted.
    terrainLauncher.current = launcher;
    if (annotationPanelOpen && painting) annotationClose.current?.focus({ preventScroll: true });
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
    const reopen = (kind === "drawing" || kind === "template") && !annotationPanelOpen;
    const next = annotationTool === kind && !reopen ? null : kind;
    if (annotationTool !== "drawing" || next !== "drawing") terrain.close();
    setAnnotationTool(next);
    setAnnotationPanelOpen(Boolean(next && annotationToolShowsSettings(next)));
    setQuietStatus(next ? t("{0} tool active", annotationToolLabel(next)) : t("Annotation tool inactive"));
  }

  async function createSceneAnnotation(kind: SceneAnnotationKind, points: VisionPoint[], radius?: number) {
    if (!selectedScene || points.length === 0) return;
    if (kind === "drawing") {
      if (terrain.active) return terrain.paint(points);
      if (drawing.shape === "eraser") return;
      if (drawing.shape === "label" && !drawing.label.trim()) {
        setAnnotationPanelOpen(true);
        setStatus(t("Type a map label before placing it."));
        return;
      }
      points = sketchPath(selectedScene, points, drawing);
      if (drawing.shape !== "label" && textOnlyDrawing(points)) {
        setStatus(t("Drag across the map to draw a mark."));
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
    const area = kind === "template" ? aimArea(selectedScene, templateBrush, points) : undefined;
    if (area && area.radius <= 0) {
      setStatus(t("Drag farther to set the template size and direction."));
      return;
    }
    const payload = {
      kind,
      points: area?.points ?? points,
      radius: area?.radius ?? radius,
      color: kind === "drawing" ? drawing.color : annotationColor(kind),
      label: kind === "drawing" ? drawing.label.trim() || undefined : annotationToolLabel(kind),
      layer: layers[kind] ?? defaultAnnotationLayer(kind),
      visibility: area && copy.current ? copy.current.audience : hasPermission("token.reveal") ? annotationVisibility : "public" as const,
      groupLabel: (area && copy.current ? copy.current.group : annotationGroupLabel).trim() || undefined,
      ...(area && templateFields(templateBrush)),
      snapToGrid: area?.snapToGrid ?? (selectedScene.gridType !== "gridless" && kind === "ping" && templateBrush.snap),
      expiresInSeconds: kind === "ping" ? pingAnnotationTtlSeconds : undefined
    };
    if (options.localGeometry) {
      if (kind === "ping") return;
      const mark: SceneAnnotation = createTimestamped("anno", { ...payload, sceneId: selectedScene.id, createdByUserId: currentUserId });
      if (area) mark.affectedTokenIds = templateTargets(selectedScene, mark, snapshot.tokens).map(({ id }) => id);
      options.localGeometry.commit(selectedScene, { annotations: [...(selectedScene.annotations ?? []), mark] });
      setQuietStatus(t("{0} added", annotationToolLabel(kind)));
      return;
    }
    const publish = () => postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/annotations`, payload, `scene:annotation:create:${kind}`);
    const scene = area && copy.current ? await copy.place(publish) : await publish();
    if (!scene || !currentMapResult(options, scene)) return;
    // Pings render locally the instant they are placed.
    if (kind === "ping") {
      setQuietStatus(t("Ping sent"));
      return;
    }
    options.applySceneToSnapshot(scene);
    setQuietStatus(t("{0} added", annotationToolLabel(kind)));
  }

  async function deleteLatestAnnotation() {
    if (!selectedScene) return;
    const annotations = selectedCurrentAnnotations;
    const annotation = annotations.at(-1);
    if (!annotation) {
      setStatus(t("No annotation to delete"));
      return;
    }
    await deleteSceneAnnotation(annotation);
  }

  function patchLocalMark(scene: Scene, mark: SceneAnnotation, patch: Partial<SceneAnnotation>) {
    const next = { ...mark, ...patch, updatedAt: new Date().toISOString() };
    if (patch.label === "") next.label = undefined;
    if (patch.groupLabel !== undefined) {
      next.groupLabel = patch.groupLabel || undefined;
      next.groupId = undefined;
    }
    if (next.kind === "template") next.affectedTokenIds = templateTargets(scene, next, snapshot.tokens).map(({ id }) => id);
    return next;
  }

  function guardMark(scene: Scene, mark: SceneAnnotation) {
    const current = objects.currentSceneForMutation(scene).annotations?.find(({ id }) => id === mark.id);
    if (!current || current.updatedAt !== mark.updatedAt || current.createdAt !== mark.createdAt || current.visibility !== mark.visibility) {
      throw new Error("This annotation changed. Review the latest map first.");
    }
  }

  async function editMark(annotation: SceneAnnotation, action: "visibility" | "move" | "delete" | "refresh" | "text", patch?: Partial<SceneAnnotation>) {
    if (!selectedScene || annotation.sceneId !== selectedScene.id || !canSave || !currentMapSeat(options, selectedScene, "scene.update")) return false;
    guardMark(selectedScene, annotation);
    if (options.localGeometry) {
      options.localGeometry.commit(selectedScene, { annotations: (selectedScene.annotations ?? []).flatMap((mark) => {
        if (mark.id !== annotation.id) return [mark];
        return patch ? [patchLocalMark(selectedScene, mark, patch)] : [];
      }) });
      return true;
    }
    const path = `/api/v1/scenes/${encodeURIComponent(selectedScene.id)}/annotations/${encodeURIComponent(annotation.id)}`;
    const scope = `scene:annotation:${action}:${annotation.id}`;
    return applySceneToSnapshot(await (patch
      ? patchSceneChildMutation(selectedScene, path, patch, scope)
      : deleteSceneChildMutation(selectedScene, path, scope)));
  }

  async function setSceneAnnotationVisibility(annotation: SceneAnnotation, visibility: "public" | "gm") {
    if (!selectedScene || !hasPermission("token.reveal")) return;
    if (!await editMark(annotation, "visibility", { visibility })) return;
    setStatus(`${annotationToolLabel(annotation.kind)} is now visible to ${visibility === "gm" ? "the GM only" : "everyone at the table"}`);
  }

  async function deleteSceneAnnotation(annotation: SceneAnnotation) {
    if (!selectedScene) return;
    if (!await editMark(annotation, "delete")) return;
    setQuietStatus(t("{0} deleted", annotationToolLabel(annotation.kind)));
  }

  async function moveSceneAnnotation(annotation: SceneAnnotation, points: VisionPoint[]) {
    if (!selectedScene || points.length === 0) return;
    const patch: { points: VisionPoint[]; radius?: number } = { points };
    if (annotation.kind === "template" && points.length >= 2 && !annotationTranslationDelta(annotation.points, points)) {
      patch.radius = normalizeAnnotationRadius(undefined, selectedScene, points, annotation.templateShape);
    }
    if (!await editMark(annotation, "move", patch)) return;
    setQuietStatus(t("Moved {0} annotation", annotationToolLabel(annotation.kind)));
  }

  async function paintFogStroke(mode: FogMode, points: VisionPoint[]) {
    if (!selectedScene || points.length === 0) return;
    const updated = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog`, {
      shape: "brush",
      mode,
      brushRadius: Math.max(28, Math.min(110, selectedScene.gridSize * 1.35)),
      points
    }, `scene:fog:brush:${mode}`);
    if (!applySceneToSnapshot(updated)) return;
    setQuietStatus(`${mode === "hide" ? "Hide" : "Reveal"} fog brush applied`);
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function undoFog() {
    if (!selectedScene) return;
    const updated = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/fog/undo`, {}, "scene:fog:undo");
    if (!applySceneToSnapshot(updated)) return;
    setStatus(t("Fog change undone"));
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function undoSceneEdit() {
    if (!selectedScene) return;
    if (options.localGeometry) { options.localGeometry.undo(selectedScene); return; }
    const updated = await postSceneMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/undo`, {}, "scene:undo");
    if (!applySceneToSnapshot(updated)) return;
    setStatus(t("Scene edit undone"));
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  function closeFogToolPanel() {
    setToolReport("");
    setToolReportTitle("Fog and vision");
    setFogBrushMode(null);
    setQuietStatus(t("Fog tools closed"));
  }

  async function showFogHistory() {
    if (!selectedScene) return;
    setAnnotationPanelOpen(false);
    setAnnotationTool(null);
    const history = await apiGet<FogHistoryEntry[]>(`/api/v1/scenes/${selectedScene.id}/fog/history`);
    if (!currentMapResult(options, selectedScene, "token.reveal")) return;
    const recent = history.slice(-8).reverse();
    setToolReportTitle("Fog history");
    setToolReport(recent.length ? recent.map(formatFogHistoryEntry).join("\n") : "No fog history for this scene.");
    setStatus(t("Fog history loaded"));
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
    if (!currentMapResult(options, selectedScene, "token.reveal")) return;
    setToolReportTitle("Vision sample");
    setToolReport(formatVisionPointSample(sample));
    setStatus(t("Vision sample loaded"));
  }

  function renderFogPanel() {
    return <>
      {mapMemory.dialog}
      {presetScope && presetScope === presetDialog && selectedScene && <DeferredPanel label={t("fog presets")}>
        <FogPresets key={presetScope} scene={selectedScene} presets={snapshot.fogPresets} requests={requests} refresh={refresh}
          realtimeSelectionRef={realtimeSelectionRef} applySceneToSnapshot={applySceneToSnapshot} setStatus={setStatus}
          isCurrent={() => currentMapSeat(options, selectedScene, "token.reveal")} close={() => setPresetDialog(undefined)} />
      </DeferredPanel>}
      <InterfaceSurface key={"fog:" + toolScope} open={activeScope === toolScope && Boolean(fogBrushMode || toolReport)} render={(closing) => (
        <section className="table-tool-panel movable-panel" data-interface-exit={closing || undefined} inert={closing} aria-label={t("Fog and vision tools")} style={fogToolPanel.style} {...fogToolPanel.panelProps}>
          <header className="floating-panel-header table-tool-panel-header" title={t("Drag panel")} {...fogToolPanel.dragHandleProps}>
            <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
            <div>
              <strong>{toolReport ? toolReportTitle : t("Fog tools")}</strong>
              <span>{toolReport ? t("Report output") : fogBrushMode ? t("{0} brush active", titleCaseLabel(fogBrushMode)) : t("Presets and vision samples")}</span>
            </div>
            <button className="icon-button" type="button" aria-label={t("Close fog and vision panel")} title={t("Close")} onClick={closeFogToolPanel}>
              <X size={15} />
            </button>
          </header>
          {mapMemory.open && <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={mapMemory.open}>{t("Map memory")}</button>}
          {openFogPresets && <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={openFogPresets}>{t("Fog presets")}</button>}
          <input aria-label={t("Vision sample x")} value={visionSampleX} placeholder="X" onChange={(event) => setVisionSampleX(event.target.value)} />
          <input aria-label={t("Vision sample y")} value={visionSampleY} placeholder="Y" onChange={(event) => setVisionSampleY(event.target.value)} />
          {toolReport && <pre>{toolReport}</pre>}
          <button className="floating-panel-resize-handle" type="button" aria-label={t("Resize fog and vision panel")} title={t("Resize panel")} {...fogToolPanel.resizeHandleProps}>
            <Grip size={13} aria-hidden="true" />
          </button>
        </section>
      )} />
    </>;
  }

  function renderAnnotationPanel(actions: AnnotationPanelActions) {
    return (
      <InterfaceSurface key={toolScope} open={activeScope === toolScope && Boolean(annotationPanelOpen && !fogBrushMode && annotationTool && annotationToolShowsSettings(annotationTool))} render={(closing) => (
        <section className="table-tool-panel annotation-panel movable-panel" data-interface-exit={closing || undefined} inert={closing} aria-label={t("Annotation layers and history")} style={annotationToolPanel.style} {...annotationToolPanel.panelProps}>
          <header className="annotation-panel-header floating-panel-header" title={t("Drag panel")} {...annotationToolPanel.dragHandleProps}>
            <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
            <div>
              <strong>{painting ? t("Paint terrain") : temporary ? t("Party sketch") : t("Annotations")}</strong>
              <span>{painting ? t("Difficult ground") : temporary ? t("Live only") : annotationTool ? annotationToolLabel(annotationTool) + " settings" : ""}</span>
            </div>
            <button ref={annotationClose} className="icon-button" type="button" aria-label={t("Close annotation settings")} onClick={() => {
              setAnnotationPanelOpen(false);
              terrainLauncher.current?.focus({ preventScroll: true });
            }}>
              <X size={15} />
            </button>
          </header>
          <DeferredPanel label={t("annotation settings")}>
            <AnnotationSettings options={options} actions={actions} tool={annotationTool} preferences={preferences}
              ink={ink} terrain={terrain} copy={copy} templateBrush={templateBrush} showDetails={!temporary && !painting}
              groupLabel={annotationGroupLabel} groupColor={annotationGroupColor} setGroupLabel={setAnnotationGroupLabel}
              setLayerVisible={setAnnotationLayerVisible} setVisibility={setSceneAnnotationVisibility} editMark={editMark}
              write={patchSceneChildMutation} undo={undoSceneEdit} toggleTool={toggleAnnotationTool} />
          </DeferredPanel>
          <button className="floating-panel-resize-handle" type="button" aria-label={t("Resize annotation panel")} title={t("Resize panel")} {...annotationToolPanel.resizeHandleProps}>
            <Grip size={13} aria-hidden="true" />
          </button>
        </section>
      )} />
    );
  }

  return {
    objects, fogBrushMode, setFogBrushMode, annotationTool, setAnnotationTool, setAnnotationPanelOpen, drawing, canSketch, openTerrain,
    visibleAnnotationLayers, templateBrush, templateShape: templateBrush.shape, setAnnotationLayerVisible, toggleAnnotationTool, createSceneAnnotation,
    deleteLatestAnnotation, deleteSceneAnnotation, moveSceneAnnotation, toggleFogBrush, paintFogStroke,
    revealFog: () => setFogAtSelection("reveal"), hideFog: () => setFogAtSelection("hide"), revealFogPolygon,
    undoFog, undoSceneEdit, showFogHistory, sampleVisionPoint, openFogPresets,
    renderFogPanel, renderAnnotationPanel, openMapMemory: mapMemory.open
  };
}
