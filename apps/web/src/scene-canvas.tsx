import type { ActionMapPick } from "./action-map-target.js";
import { LazyZoneMarks } from "./combat-zones/lazy-marks.js";
import { summonGlyphs } from "./combat-zones/summons.js";
import { frameOnBoard, type BoardFrame } from "./board-framing.js";
import { ProjectedGridOverlay, templateSpan } from "./projected-grid.js";
import type { GridAlignment } from "./grid-alignment.js";
import { GridAlignmentSurface } from "./grid-alignment-surface.js";
import { gridMetrics, gridPathLength, isHexGrid, isProjectedGrid, sceneGridOverlayVisible, annotationTranslationDelta, clampScenePoint, normalizeAnnotationRadius, sceneGridOrigin, sceneGridSize } from "@open-tabletop/core";
import type { Actor, CombatZone, FogMode, MapAsset, Scene, SceneAnnotation, SceneAnnotationKind, SceneAnnotationLayer, SceneTemplateShape, Token, TokenLayer, VisionPoint, VisionSnapshot } from "@open-tabletop/core";
import { mapCrossOrigin } from "./board-map-image.js";
import { assetBlobUrl, baseUrl, getSessionTransportEpoch, type CampaignMemberInfo } from "./api.js";
import { seatStorageScope } from "./table-seat.js";
import { isMapVideoMimeType, isSceneWeather, snapScenePointToGrid } from "@open-tabletop/core";
import { MapEffects } from "./map-effects.js";
import { combatantView, openingSelectionView, openingVaultView, playerMapHero, useMapCamera } from "./use-map-camera.js";
import { useMedia } from "./use-media.js";
import { viewportCenter, type CameraAnchor } from "./map-camera.js";
import { PartySketches } from "./sketch/marks.js";
import { drawingUnderPoint, type DrawingStyle } from "./sketch/stroke.js";
import { createPointerFrame } from "./board-pointer-frame.js";
import {
  BoardDraft, SceneAnnotationShape, annotationColor, annotationEditHandles, annotationGroupKey, annotationLabel,
  annotationToolLabel, defaultAnnotationLayer, draftAnnotation, editedAnnotationPoints, isDistanceMeasurementTool,
  isKeyboardFogGestureKind, isTransientMeasurementTool, movedKeyboardGesture, strokeAt,
  type AnnotationMoveDraft, type BoardStroke, type KeyboardBoardGesture,
} from "./board-drawing.js";
export * from "./board-drawing.js";
import type { ActiveAnnotationTool, AnnotationTool } from "./workspace-types.js";
import type { TableSignals } from "./table-signals.js";
import { WaypointRuler, type RulerActions } from "./ruler/waypoints.js";
import { AnimatedMap } from "./animated-map.js";
import { hasLampMotion, mapHasMotion, useBoardMotionPaused } from "./scene-motion.js";
import { SceneWeatherLayer } from "./scene-weather.js";
import { DaylightTint } from "./scene-daylight.js";
import { BrickWall, ChevronUp, Circle, Crosshair, Eraser, Eye, Layers, Map as MapIcon, MapPin, Paintbrush, PencilLine, PencilRuler, Pentagon, Plus, Ruler, Shapes, Swords, Triangle, X, ZoomIn, ZoomOut, RefreshCw, Hand, RotateCcw, Boxes, ScrollText } from "lucide-react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { memo, useImperativeHandle, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { boardRenderCounts } from "./board-render-counts.js";
import type { BoardTokenFrameChange, UndoBoardMove } from "./board-history.js";
import { computeTokenMovements, formatGridDistance } from "./board-animation.js";
import { scenePointFromClient } from "./board-geometry.js";
import { activeSceneAnnotations, nextAnnotationExpiryMs, pingAnnotationTtlSeconds } from "./annotation-expiry.js";
import { actorConditionLabels } from "./actor-conditions.js";
import { HitNumbers, MomentWords } from "./hit-numbers.js";
import { actorHealth, canShowVitals } from "./actor-rails.js";
import { templateTargets, tokenCenter, walkedScene } from "@open-tabletop/core";
export { tokenCenter };
import { aimArea, type TemplateBrush } from "./templates/aim.js";
import { errorMessage, formatNumber, titleCaseLabel } from "./sheet-format.js";
import type { TokenDropPayload } from "./token-drag.js";
import type { BoardImages } from "./board-image-import.js";
import { boardDropEvents } from "./board-drop.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { DynamicVisibilityMask } from "./scene-visibility-mask.js";
import { useMapMemory } from "./scene-memory-view.js";
import { afterMapPan, anchorScrollDelta, exceedsPanThreshold, scrollKeepingViewCentre, createMapTouches, wheelEventZoomsMap, wheelZoomFactor, zoomAnchorAt, type BoardRect, type MapScroll, type ViewportPoint, type ZoomAnchor } from "./map-viewport-gestures.js";
import { TokenContextMenu, tokenContextMenuActions } from "./token-context-menu.js";
import { DeferredPanel, LazyMovementPlanner } from "./deferred-panels.js";
import { planningSeat, planningSelection } from "./movement-controls.js";
import { BackToHero, findableTokens, finderZoom, raiseStackedPiece, TokenFinder } from "./token-finder.js";
import { BoardActions, useBoardDisclosure } from "./board-actions.js";
import { Footprints } from "lucide-react";
import { useInterfacePresence } from "./interface-presence.js";
import { preferredMapRenderer, useBoardCanvasLayers } from "./board-canvas-layers.js";
import { BoardDarknessLayer, BoardDifficultTerrainLayer, BoardLightingLayer, BoardStructureHandles, BoardVisionMaskLayer, BoardWallLayer, type BoardStructureHandlers } from "./board-layers.js";
import { useStableHandlers, useStructurallyStable } from "./board-render-stability.js";
import { ForegroundTools, type SceneForegroundProps } from "./scene-foreground-editor.js";
import { SceneLevelMarkers, SceneLevelTools } from "./scene-level-tools.js";
import type { SceneLevelProps } from "./scene-level-client.js";
import type { DoorProps } from "./door-client.js";
import { previewDoorWalls } from "./door-preview.js";
import { useDoorTools } from "./door-tools.js";
import { lampAccess, type TokenLampProps } from "./token-lamp-access.js";
import { ForegroundMessages, SceneForegroundLayer } from "./scene-foreground-layer.js";
import { ScenePinDialog, ScenePinMarkers, type PinSelection, type ScenePinProps } from "./scene-map-pins.js";
import { BoardToken, type BoardTokenHandlers } from "./board-token.js";
import { createTokenPointer, tokenPosition, type TokenMotion } from "./board-token-motion.js";
import {
  selectionBoxRect, tokenCornerResizeHandles, tokenFrame, tokenFrameChanged, tokenIntersectsRect,
  type SelectionBoxDraft, type TokenFrame, type TokenFrameOverrides,
  type TokenMovePersistenceChange, type TokenResizeHandle, type TokenSelectionOptions,
} from "./board-token-geometry.js";
import { scheduleTokenRecentre, tokenInteractions, type KeyboardMoveFrame } from "./board-token-input.js";
export * from "./board-token-geometry.js";
export { tokenVisualScale, largeTokenVisualScale, tokenVisualScaleFor } from "./board-token-motion.js";
import { BoardAuras } from "./board-auras.js";
import { auraLabel, displayAuras } from "./token-auras.js";
import { safeLightCssColor } from "./light-color.js";
import { t } from "./i18n.js";
import { initialStoredPanelFlag, persistStoredPanelFlag } from "./startup-state.js";
import { mapToolsHiddenStorageKey } from "./workspace-ui-constants.js";

export { lightPolygonClassName, polygonPoints, visionPolygonClassName } from "./board-layers.js";

const noDifficultTerrain: NonNullable<Scene["difficultTerrain"]> = [];
const annotationExpiryTimerSlackMs = 25;
const maxBrowserTimerDelayMs = 2_147_483_647;
const annotationLayers: SceneAnnotationLayer[] = ["measurement", "effects", "drawings", "notes"];
export { sceneGridOverlayVisible };

interface SceneViewportSize {
  width: number;
  height: number;
}

export function isUsableImageAsset(asset: MapAsset): boolean {
  return asset.mimeType.startsWith("image/") && asset.lifecycle?.status !== "deleted";
}

export function useAnnotationExpiryClock(annotations: readonly Pick<SceneAnnotation, "expiresAt">[] | undefined): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const nextExpiry = nextAnnotationExpiryMs(annotations, nowMs);
    if (nextExpiry === undefined) return;

    const delayMs = Math.max(0, Math.min(nextExpiry - Date.now() + annotationExpiryTimerSlackMs, maxBrowserTimerDelayMs));
    const timeoutId = window.setTimeout(() => setNowMs(Date.now()), delayMs);
    return () => window.clearTimeout(timeoutId);
  }, [annotations, nowMs]);

  return nowMs;
}


const keyboardHandle = -1;

export interface MapPanDraft {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
  moved: boolean;
  clearSelectionOnClick: boolean;
}


export type ToolAction = () => void | Promise<void>;

export function boardArrowDelta(key: string, scene: Pick<Scene, "gridSize" | "gridType">, fine: boolean): VisionPoint | undefined {
  if (!fine && isProjectedGrid(scene.gridType)) {
    const { q, r } = gridMetrics(scene);
    if (key === "ArrowRight") return q;
    if (key === "ArrowLeft") return { x: -q.x, y: -q.y };
    if (key === "ArrowDown") return r;
    if (key === "ArrowUp") return { x: -r.x, y: -r.y };
    if (isHexGrid(scene.gridType)) {
      if (key === "PageUp") return { x: q.x - r.x, y: q.y - r.y };
      if (key === "PageDown") return { x: r.x - q.x, y: r.y - q.y };
    }
    return undefined;
  }
  const step = fine ? 1 : scene.gridType === "gridless" ? 10 : sceneGridSize(scene);
  if (key === "ArrowUp") return { x: 0, y: -step };
  if (key === "ArrowDown") return { x: 0, y: step };
  if (key === "ArrowLeft") return { x: -step, y: 0 };
  if (key === "ArrowRight") return { x: step, y: 0 };
  return undefined;
}

export function movedKeyboardCursor(scene: Pick<Scene, "width" | "height">, cursor: VisionPoint, delta: VisionPoint): VisionPoint {
  return clampScenePoint(scene, { x: cursor.x + delta.x, y: cursor.y + delta.y });
}

export async function runAnnouncedSceneCanvasMutation(
  action: () => Promise<void>,
  announce: (message: string) => void,
  messages: { pending: string; success: string; failure: string }
): Promise<void> {
  announce(messages.pending);
  try {
    await action();
    announce(messages.success);
  } catch (error) {
    announce(`${messages.failure}: ${errorMessage(error)}. Use Retry to try again.`);
    throw error;
  }
}


export const tokenLayers: Array<{ id: TokenLayer; label: string; compactLabel: string; description: string }> = [
  { id: "map", label: "Map & Background", compactLabel: "Props", description: "Scene props and map dressing below playable tokens." },
  { id: "player", label: "Player Objects & Tokens", compactLabel: "Players", description: "Player-visible, selectable combat and interaction tokens." },
  { id: "gm", label: "GM Info Overlay", compactLabel: "GM", description: "GM-only tokens and notes hidden from players." }
];

export const tokenLayerRanks: Record<TokenLayer, number> = { map: 0, player: 1, gm: 2 };


export const battleMapZoomMin = 0.5;

export const battleMapZoomMax = 6;

export const battleMapZoomStep = 0.25;

const zoomAnchorHoldMs = 200;


export function clampBattleMapZoom(value: number): number {
  return Math.max(battleMapZoomMin, Math.min(battleMapZoomMax, Number(value.toFixed(2))));
}


/** The part of the viewport a whole map may fill. Its padding keeps the map
 * clear of the tool dock, beyond the 10px a side that every size allows for. */
function mapRoom(viewport: HTMLElement, width = viewport.clientWidth, height = viewport.clientHeight): SceneViewportSize {
  const style = getComputedStyle(viewport);
  const spare = (start: string, end: string) => Math.max(0, (Number.parseFloat(start) || 0) + (Number.parseFloat(end) || 0) - 20);
  return { width: width - spare(style.paddingLeft, style.paddingRight), height: height - spare(style.paddingTop, style.paddingBottom) };
}

export function battleMapBoardDimensions(scene: Pick<Scene, "width" | "height">, viewport: SceneViewportSize, zoom: number): { width: number; height: number } {
  const aspect = Math.max(0.1, scene.width / Math.max(1, scene.height));
  // A short map row can be shorter than a single phone toolbar. Fit is
  // defined by that row, without forcing the board under adjacent controls.
  const availableWidth = Math.max(1, viewport.width - 20);
  const availableHeight = Math.max(1, viewport.height - 20);
  const baseWidth = Math.min(availableWidth, availableHeight * aspect);
  const baseHeight = baseWidth / aspect;
  const safeZoom = clampBattleMapZoom(zoom);
  return {
    width: Math.max(1, Math.round(baseWidth * safeZoom)),
    height: Math.max(1, Math.round(baseHeight * safeZoom))
  };
}


export function formatBattleMapZoom(value: number): string {
  return `${Math.round(value * 100)}%`;
}


export function tokenLayer(token?: Pick<Token, "layer">): TokenLayer {
  return token?.layer === "map" || token?.layer === "gm" || token?.layer === "player" ? token.layer : "player";
}


export function tokenLayerLabel(layer: TokenLayer): string {
  return tokenLayers.find((item) => item.id === layer)?.label ?? "Player Objects & Tokens";
}


export function nextTokenLayer(layer: TokenLayer): TokenLayer {
  const currentIndex = tokenLayers.findIndex((item) => item.id === layer);
  if (currentIndex < 0) return "player";
  return tokenLayers[(currentIndex + 1) % tokenLayers.length]?.id ?? "player";
}


// Dense artwork already outlines most walls. Keep every portal usable and
// leave blank boards legible even if the only floor plan is the wall layer.
function geometryShown(scene: Scene | undefined, preference?: boolean) {
  return preference ?? (!scene?.backgroundAssetId || scene.walls.length + scene.lights.length < 24);
}

export function MapLayerStack(props: { scene?: Scene; onChooseLight?(id: string): void; showGeometry?: boolean; onEditGeometry?(): void; onToggleGeometry?(visible: boolean): void; tokens: Token[]; activeTokenLayer: TokenLayer; fogActive: boolean; visibleAnnotationLayers: Record<SceneAnnotationLayer, boolean>; onSelectTokenLayer(layer: TokenLayer): void; onToggleAnnotationLayer(layer: SceneAnnotationLayer, visible: boolean): void }) {
  const showGeometry = geometryShown(props.scene, props.showGeometry);
  const sceneTokens = props.scene ? props.tokens.filter((token) => token.sceneId === props.scene!.id) : [];
  const layerCounts = tokenLayers.reduce<Record<TokenLayer, number>>((counts, layer) => {
    counts[layer.id] = sceneTokens.filter((token) => tokenLayer(token) === layer.id).length;
    return counts;
  }, { map: 0, player: 0, gm: 0 });
  const annotationExpiryNow = useAnnotationExpiryClock(props.scene?.annotations);
  const annotationCount = useMemo(() => activeSceneAnnotations(props.scene?.annotations, annotationExpiryNow).length, [annotationExpiryNow, props.scene?.annotations]);
  const visibleAnnotationCount = annotationLayers.filter((layer) => props.visibleAnnotationLayers[layer]).length;
  return (
    <aside className="map-layer-stack" aria-label={t("Map layer stack")}>
      <div className="map-layer-stack-heading">
        <span>{t("Layers")}</span>
        <strong>{props.scene?.name ?? t("No scene")}</strong>
      </div>
      <div className="map-layer-row">
        <span>{t("Map")}</span>
        <strong>{props.scene?.backgroundAssetId ? t("background") : t("empty")}</strong>
      </div>
      {tokenLayers.map((layer) => (
        <button className={`map-layer-row map-layer-button ${props.activeTokenLayer === layer.id ? "active" : ""}`} type="button" aria-pressed={props.activeTokenLayer === layer.id} title={layer.description} key={layer.id} onClick={() => props.onSelectTokenLayer(layer.id)}>
          <span>{layer.compactLabel}</span>
          <strong>{formatNumber(layerCounts[layer.id])}</strong>
        </button>
      ))}
      {Boolean(props.scene?.foregroundTiles?.length) && <div className="map-layer-row"><span>{t("Foreground")}</span><strong>{props.scene?.foregroundTiles?.length}</strong></div>}
      {props.onEditGeometry && <button className="map-layer-row map-layer-button" type="button" aria-haspopup="dialog"
        onClick={props.onEditGeometry}><span>{t("Walls & lights")}</span><strong>{t("Edit")}</strong></button>}
      {props.onToggleGeometry && props.scene && (props.scene.walls.length > 0 || props.scene.lights.length > 0) && (
        <button className="map-layer-row map-layer-button" type="button" aria-label={t("Wall and light handles")} aria-pressed={showGeometry}
          title={t("Show or hide editing handles. Doors and windows remain usable.")} onClick={() => props.onToggleGeometry?.(!showGeometry)}>
          <span>{t("Wall & light handles")}</span><strong>{showGeometry ? t("Shown") : t("Hidden")}</strong>
        </button>
      )}
      {props.onChooseLight && props.scene && props.scene.lights.length > 0 && (
        <select className="map-light-picker" aria-label={t("Choose light")} value=""
          onChange={event => { if (event.currentTarget.value) props.onChooseLight?.(event.currentTarget.value); }}>
          <option disabled value="">{t("Choose light")}</option>
          {props.scene.lights.map((light, index) => (
            <option key={light.id} value={light.id}>
              {light.kind === "darkness" ? t("Darkness {0}", formatNumber(index + 1)) : t("Light {0}", formatNumber(index + 1))}
              {" · "}{formatNumber(Math.round(light.x))}, {formatNumber(Math.round(light.y))}
            </option>
          ))}
        </select>
      )}
      <details className="map-layer-row map-layer-details">
        <summary>
          <span>{t("Annotations")}</span>
          <strong>{t("{0} / {1} shown", formatNumber(annotationCount), formatNumber(visibleAnnotationCount))}</strong>
        </summary>
        <div className="map-layer-toggles">
          {annotationLayers.map((layer) => (
            <label className="inline-check" key={layer}>
              <input type="checkbox" checked={props.visibleAnnotationLayers[layer]} onChange={(event) => props.onToggleAnnotationLayer(layer, event.target.checked)} />
              <span>{titleCaseLabel(layer)}</span>
            </label>
          ))}
        </div>
      </details>
      <div className="map-layer-row">
        <span>{t("Fog")}</span>
        <strong>{props.fogActive ? t("active") : t("off")}</strong>
      </div>
    </aside>
  );
}

/** Only a verified seat with known bytes can keep its bitmap across signed URL renewals. */
export function sceneMapImageKey(asset: MapAsset, scene: Pick<Scene, "campaignId" | "id">, userId: string, epoch: number, seat?: CampaignMemberInfo) {
  const verified = seat?.active && seat.campaignId === scene.campaignId && asset.campaignId === scene.campaignId
    && seat.userId === userId && seat.user.id === userId ? seat : undefined;
  const scope = JSON.stringify([epoch, userId, scene.campaignId, scene.id, verified && seatStorageScope(verified), verified?.updatedAt,
    asset.campaignId, asset.id, asset.updatedAt, asset.checksum]);
  return scope + (verified && asset.checksum ? asset.url : assetBlobUrl(asset));
}

/** Keep the real light elements for the DOM renderer and for captures. */
const BoardLightSources = memo(function BoardLightSources({ lights, width, height }: Pick<Scene, "lights" | "width" | "height">) {
  return lights.map((light) => {
    const color = safeLightCssColor(light.color, light.kind);
    return (
      <div
        className={`light-source ${light.kind ?? "light"}`}
        key={light.id}
        style={{
          left: `${(light.x / width) * 100}%`,
          top: `${(light.y / height) * 100}%`,
          width: `${(light.radius / width) * 200}%`,
          background: `radial-gradient(circle, ${color} 0%, ${color} 22%, transparent 72%)`,
          opacity: light.intensity ?? 0.18,
          pointerEvents: "none"
        }}
        aria-hidden="true"
      />
    );
  });
});

/** Only these fading labels need a follow-up render after a move. */
const TokenMoveDistances = memo(function TokenMoveDistances({ scene, orderedTokens, plannedIds }: {
  scene: Scene;
  orderedTokens: Token[];
  plannedIds: string[];
}) {
  const previousSceneTokensRef = useRef<Token[]>([]);
  const tokenMoveSeqRef = useRef(0);
  const [tokenMoveDistances, setTokenMoveDistances] = useState<Record<string, { distancePx: number; seq: number }>>({});

  useEffect(() => {
    const previous = previousSceneTokensRef.current;
    previousSceneTokensRef.current = orderedTokens;
    if (previous.length === 0) return;
    const movements = computeTokenMovements(previous, orderedTokens, { minDistancePx: Math.max(2, scene.gridSize * 0.1) });
    if (movements.length === 0) return;
    setTokenMoveDistances((current) => {
      const next = { ...current };
      for (const movement of movements) {
        // The planner displays the actual route cost. A straight-line
        // measurement here would contradict a detour or difficult terrain.
        if (plannedIds.includes(movement.tokenId)) { delete next[movement.tokenId]; continue; }
        tokenMoveSeqRef.current += 1;
        next[movement.tokenId] = { distancePx: gridPathLength(scene, movement.from, movement.to), seq: tokenMoveSeqRef.current };
      }
      return next;
    });
  }, [orderedTokens, scene.gridSize, scene.gridType, scene.gridOrigin, plannedIds]);

  return orderedTokens.map((token) => {
    const moveDistance = tokenMoveDistances[token.id];
    if (!moveDistance) return null;
    const frame = tokenFrame(token);
    const centerX = frame.x + frame.width / 2;
    const centerY = frame.y + frame.height / 2;
    return (
      <span
        key={`${token.id}-move-${moveDistance.seq}`}
        className="token-move-distance"
        style={{ left: `${(centerX / scene.width) * 100}%`, top: `${(centerY / scene.height) * 100}%` }}
        aria-hidden="true"
      >
        {scene.gridType === "gridless" ? t("Manual distance") : formatGridDistance(moveDistance.distancePx, scene.gridSize)}
      </span>
    );
  });
});

export function SceneCanvas(props: ScenePinProps & SceneForegroundProps & SceneLevelProps & TokenLampProps & DoorProps & {
  liveMap?: boolean;
  frameCombatant?: React.Ref<(tokenId: string, fromInspector: boolean) => void>;
  actionPick?: ActionMapPick; combatZones?: CombatZone[]; deviceSeat?: CampaignMemberInfo; boardOverlay?: React.ReactNode; boardFrame?: BoardFrame; showGeometry?: boolean; tableSignals?: TableSignals; canShareRuler?: boolean; drawing?: DrawingStyle; onEraseDrawing?(annotation: SceneAnnotation): Promise<void>; combatActive?: boolean; readOnly?: boolean; displayDimensions?: { width: number; height: number }; scene: Scene; zoom: number; backgroundAsset?: MapAsset; selectedAssetId?: string; assets: MapAsset[]; tokens: Token[]; actors: Actor[]; boardCurrentUserId: string; canSeeAllVitals: boolean; currentTurnTokenIds: string[]; nextTurnTokenIds: string[]; vision?: VisionSnapshot; visionPreviewLabel?: string; selectedTokenId: string; selectedTokenIds: string[]; activeTokenLayer: TokenLayer; fogBrushMode: FogMode | null; annotationTool: AnnotationTool; calibration?: GridAlignment; templateShape: SceneTemplateShape; templateBrush?: TemplateBrush; visibleAnnotationLayers: Record<SceneAnnotationLayer, boolean>; canDropToken: boolean; canMoveToken: boolean; canUpdateAnnotations: boolean; canResizeToken: boolean; canUpdateTokenLayer: boolean; onSelect(id: string, options?: TokenSelectionOptions): void; onInspectToken(id: string): void; onSelectMany(ids: string[], options?: TokenSelectionOptions): void; onSelectBackgroundAsset(assetId: string): void; onClearSelection(): void; onMoved(): Promise<void>; onTokenMovePersist(changes: TokenMovePersistenceChange[]): Promise<void | UndoBoardMove>; onTokenResizePersist(token: Token, frame: TokenFrame): Promise<void>; onTokenResizeCommit(changes: BoardTokenFrameChange[]): void; onTokenLayerCycle(token: Token): Promise<void>; onTokenDrop(payload: TokenDropPayload, point: VisionPoint): Promise<void>; onBoardImages?: BoardImages; onFogStroke(mode: FogMode, points: VisionPoint[]): Promise<void>; onAnnotationCreate(kind: SceneAnnotationKind, points: VisionPoint[], radius?: number): Promise<void>; onAnnotationMove(annotation: SceneAnnotation, points: VisionPoint[]): Promise<void>; onTogglePortal(wall: Scene["walls"][number], toggleLock?: boolean | "reveal"): Promise<void>; onSetLightAnimation?(lightId: string, animation: NonNullable<Scene["lights"][number]["animation"]>): void; selectedOverlay: { type: "annotation" | "wall" | "light"; id: string } | null; onSelectOverlay(next: { type: "annotation" | "wall" | "light"; id: string } | null): void; onZoomBy(delta: number): void; onTokenTarget?(tokenId: string, targeted: boolean): void | Promise<void> }) {
  boardRenderCounts.scene += 1;
  const [showTokenNames, setShowTokenNames] = useState(false);
  useEffect(() => {
    const show = (event: KeyboardEvent) => { if (event.key === "Alt") setShowTokenNames(true); };
    const hide = (event: KeyboardEvent) => { if (event.key === "Alt") setShowTokenNames(false); };
    const clear = () => setShowTokenNames(false);
    window.addEventListener("keydown", show);
    window.addEventListener("keyup", hide);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", show);
      window.removeEventListener("keyup", hide);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const mutationAction = useRetryableAction(props.scene.id);
  const calibration = props.readOnly || props.visionPreviewLabel ? undefined : props.calibration;
  const calibrationActive = Boolean(calibration);
  const [tokenMotion, setTokenMotion] = useState<TokenMotion>();
  const [tokenPointer] = useState(() => createTokenPointer(setTokenMotion));
  const [tokenFrameOverrides, setTokenFrameOverrides] = useState<TokenFrameOverrides>({});
  const [dropActive, setDropActive] = useState(false);
  const [mapPanning, setMapPanning] = useState(false);
  const [selectionBox, setSelectionBox] = useState<SelectionBoxDraft | null>(null);
  const [stroke] = useState(() => createPointerFrame<BoardStroke | null>(null));
  const ruler = useRef<RulerActions>(null);
  const measuringRoute = !props.readOnly && !calibrationActive && props.annotationTool === "ruler";
  const [annotationMoveDraft, setAnnotationMoveDraft] = useState<AnnotationMoveDraft | null>(null);
  const pointerSelectedTokenRef = useRef<string | null>(null);
  const mapPanRef = useRef<MapPanDraft | null>(null);
  const selectionBoxRef = useRef<SelectionBoxDraft | null>(null);
  const annotationMoveDraftRef = useRef<AnnotationMoveDraft | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState<SceneViewportSize>({ width: 960, height: 640 });
  const [plannedIds, setPlannedIds] = useState<string[]>([]);
  const planner = plannedIds[0];
  const planFor = useCallback((id?: string) => setPlannedIds(id ? [id] : []), []);
  const tokens = useMemo(() => props.tokens.filter((token) => token.sceneId === props.scene.id), [props.tokens, props.scene.id]);
  const activeLayerTokenIds = useMemo(() => new Set(tokens.filter((token) => tokenLayer(token) === props.activeTokenLayer).map((token) => token.id)), [tokens, props.activeTokenLayer]);
  const movementLocks = useMemo(() => new Set(props.canResizeToken || props.canUpdateAnnotations ? [] :
    tokens.filter((token) => token.locked).map((token) => token.id)), [tokens, props.canResizeToken, props.canUpdateAnnotations]);
  const orderedTokens = useMemo(
    () => [...tokens].sort((a, b) => tokenLayerRanks[tokenLayer(a)] - tokenLayerRanks[tokenLayer(b)]),
    [tokens]
  );
  const boardTokenById = useMemo(() => new Map(tokens.map((token) => [token.id, token])), [tokens]);
  const orderedActiveLayerTokens = useMemo(() => orderedTokens.filter((token) => activeLayerTokenIds.has(token.id)), [orderedTokens, activeLayerTokenIds]);
  const summons = useMemo(() => summonGlyphs(props.combatZones), [props.combatZones]);
  // Webs and ice cost the same extra movement here as they do on the server.
  const planned = useMemo(() => walkedScene(props.scene, props.combatZones, props.tokens), [props.scene, props.combatZones, props.tokens]);
  const auraTokens = useMemo(() => orderedTokens.filter((token) => token.auras?.length), [orderedTokens]);
  const selectedTokenIdSet = useMemo(() => new Set(props.selectedTokenIds), [props.selectedTokenIds]);
  const selectedViewportToken = boardTokenById.get(props.selectedTokenId);
  const stackTop = props.readOnly || props.visionPreviewLabel ? undefined : boardTokenById.get(planner ?? props.selectedTokenId);
  const actorById = useMemo(() => new Map(props.actors.map((actor) => [actor.id, actor])), [props.actors]);
  const visibleHealth = useMemo(() => new Map(orderedTokens.flatMap((token) => {
    const actor = token.actorId ? actorById.get(token.actorId) : undefined;
    const health = actorHealth(actor);
    return health && canShowVitals(actor, token, props.boardCurrentUserId, props.canSeeAllVitals) ? [[token.id, { current: health.current, token }] as const] : [];
  })), [orderedTokens, actorById, props.boardCurrentUserId, props.canSeeAllVitals]);
  const paintedTokens = useMemo(() => raiseStackedPiece(orderedTokens, stackTop), [orderedTokens, stackTop]);
  const [keyboardCursor, setKeyboardCursor] = useState<VisionPoint>(() => ({ x: Math.round(props.scene.width / 2), y: Math.round(props.scene.height / 2) }));
  const [keyboardGesture, setKeyboardGesture] = useState<KeyboardBoardGesture | null>(null);
  const [keyboardCursorVisible, setKeyboardCursorVisible] = useState(false);
  const [keyboardStatus, setKeyboardStatus] = useState("Board ready");
  const keyboardMovePendingRef = useRef(false);
  const keyboardMoveFrameRef = useRef<KeyboardMoveFrame | undefined>(undefined);
  const keyboardInstructionsId = useId();
  const tokenImageAssets = useMemo(() => new Map(props.assets.filter(isUsableImageAsset).map((asset) => [asset.id, asset])), [props.assets]);
  const currentTurnTokenIdSet = useMemo(() => new Set(props.currentTurnTokenIds), [props.currentTurnTokenIds]);
  const nextTurnTokenIdSet = useMemo(() => new Set(props.nextTurnTokenIds), [props.nextTurnTokenIds]);
  const annotationExpiryNow = useAnnotationExpiryClock(props.scene.annotations);
  const [annotationOverrides, setAnnotationOverrides] = useState<Record<string, VisionPoint[]>>({});
  const [localPings, setLocalPings] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const localPingSeqRef = useRef(0);
  useEffect(() => {
    // Drop an optimistic override once the server confirms the moved points
    // (or the annotation disappears); until then the annotation stays where
    // the user dropped it instead of rubber-banding to stale server state.
    setAnnotationOverrides((current) => {
      const entries = Object.entries(current);
      if (entries.length === 0) return current;
      const next: Record<string, VisionPoint[]> = {};
      let changed = false;
      for (const [id, points] of entries) {
        const server = props.scene.annotations?.find((annotation) => annotation.id === id);
        const confirmed = !server || (server.points.length === points.length && server.points.every((point, index) => point.x === points[index]!.x && point.y === points[index]!.y));
        if (confirmed) changed = true;
        else next[id] = points;
      }
      return changed ? next : current;
    });
  }, [props.scene.annotations]);
  const visibleAnnotations = useMemo(
    () => activeSceneAnnotations(props.scene.annotations, annotationExpiryNow).filter((annotation) => props.visibleAnnotationLayers[annotation.layer ?? defaultAnnotationLayer(annotation.kind)] !== false),
    [annotationExpiryNow, props.scene.annotations, props.visibleAnnotationLayers]
  );
  const displayAnnotations = useMemo(
    () =>
      visibleAnnotations.map((annotation) => {
        const points = annotationMoveDraft?.annotationId === annotation.id ? annotationMoveDraft.points : annotationOverrides[annotation.id];
        if (!points) return annotation;
        const radius = annotation.kind === "template" && points.length >= 2 && !annotationTranslationDelta(annotation.points, points)
          ? normalizeAnnotationRadius(undefined, props.scene, points, annotation.templateShape) : annotation.radius;
        return { ...annotation, points, radius };
      }),
    [visibleAnnotations, annotationMoveDraft, annotationOverrides, props.scene]
  );
  const renderedAnnotations = useMemo(
    () => displayAnnotations.filter(({ kind, createdByUserId, points: [point] }) =>
      kind !== "ping" || createdByUserId !== props.boardCurrentUserId || !point ||
      !localPings.some((ping) => ping.x === point.x && ping.y === point.y)),
    [displayAnnotations, localPings, props.boardCurrentUserId]
  );
  // A reconciled snapshot arrives as new objects even when nothing changed; keep the old references then, so the memoised layers below skip.
  const vision = useStructurallyStable(props.vision?.sceneId === props.scene.id ? props.vision : undefined);
  const memory = useMapMemory(props.scene, vision, Boolean(props.readOnly || props.visionPreviewLabel), props.deviceSeat);
  const doors = useDoorTools(props.scene, tokens, vision,
    props.readOnly || props.visionPreviewLabel || vision?.userId !== props.boardCurrentUserId ? undefined : props.onDoorInteraction);
  const authoredWalls = useStructurallyStable(props.scene.walls);
  const previewWalls = Boolean(props.visionPreviewLabel || props.readOnly);
  const sceneWalls = useMemo(() => previewWalls ? previewDoorWalls({ walls: authoredWalls }).walls : authoredWalls,
    [previewWalls, authoredWalls]);
  const compactGeometry = !geometryShown(props.scene, props.showGeometry);
  const [pinSelection, selectPin] = useState<PinSelection>();
  useEffect(() => selectPin(undefined), [props.scene.id, props.boardCurrentUserId]);
  const sceneLights = useStructurallyStable(props.scene.lights);
  const difficultTerrain = useStructurallyStable(props.scene.difficultTerrain ?? noDifficultTerrain);
  const lightPolygons = useMemo(() => vision?.polygons.filter((polygon) => polygon.source === "light" && polygon.lightingEffect !== "darkness" && polygon.points.length > 2) ?? [], [vision]);
  const darknessPolygons = useMemo(() => vision?.polygons.filter((polygon) => polygon.lightingEffect === "darkness" && polygon.points.length > 2) ?? [], [vision]);
  const nonmagicalDarknessPolygons = useMemo(() => darknessPolygons.filter((polygon) => !polygon.magical), [darknessPolygons]);
  const magicalDarknessPolygons = useMemo(() => darknessPolygons.filter((polygon) => polygon.magical), [darknessPolygons]);
  const nonmagicalDarknessBypassPolygons = useMemo(() => vision?.polygons.filter((polygon) => polygon.source === "token" && polygon.points.length > 2 && ["darkvision", "blindsight", "tremorsense", "truesight"].includes(polygon.senseType ?? "")) ?? [], [vision]);
  const magicalDarknessBypassPolygons = useMemo(() => vision?.polygons.filter((polygon) => polygon.source === "token" && polygon.points.length > 2 && ["blindsight", "tremorsense", "truesight"].includes(polygon.senseType ?? "")) ?? [], [vision]);
  const revealedPolygons = useMemo(() => (vision?.fogActive ? vision.polygons.filter((polygon) => polygon.source !== "light" && polygon.mode !== "hide" && polygon.points.length > 2) : []), [vision]);
  const hiddenPolygons = useMemo(() => (vision?.fogActive ? vision.polygons.filter((polygon) => polygon.source === "fog" && polygon.mode === "hide" && polygon.points.length > 2) : []), [vision]);
  // A read-only preview and the live board can show the same scene at once.
  const maskScope = props.readOnly ? props.scene.id + "-" + keyboardInstructionsId : props.scene.id;
  const maskId = `vision-mask-${maskScope}`;
  const mundaneDarknessMaskId = `mundane-darkness-mask-${maskScope}`;
  const magicalDarknessMaskId = `magical-darkness-mask-${maskScope}`;
  const boardDimensions = useMemo(() => props.readOnly && props.displayDimensions
    ? props.displayDimensions
    : battleMapBoardDimensions(props.scene, viewportSize, props.zoom),
    [props.readOnly, props.displayDimensions, props.scene.height, props.scene.width, props.zoom, viewportSize.height, viewportSize.width]);
  const drawingPixel = boardDimensions.width > 0 ? props.scene.width / boardDimensions.width : 1;
  const boardStyle = {
    aspectRatio: `${props.scene.width} / ${props.scene.height}`,
    width: `${boardDimensions.width}px`,
    height: `${boardDimensions.height}px`,
    "--map-zoom": String(props.zoom)
  } as CSSProperties;
  const showGridOverlay = !calibrationActive && sceneGridOverlayVisible(props.scene);
  const [mapRenderer] = useState(preferredMapRenderer);
  const lampMotion = hasLampMotion(lightPolygons);
  const motionPaused = useBoardMotionPaused(props.boardCurrentUserId, boardRef,
    lampMotion || Boolean(props.tableSignals) || mapHasMotion(props.scene, props.backgroundAsset));
  const mapImageRef = useRef<HTMLImageElement>(null);
  const mapUrl = props.backgroundAsset && assetBlobUrl(props.backgroundAsset);
  const imageKey = props.backgroundAsset && sceneMapImageKey(props.backgroundAsset, props.scene, props.boardCurrentUserId, getSessionTransportEpoch(), props.deviceSeat);

  useEffect(() => {
    setKeyboardCursor({ x: Math.round(props.scene.width / 2), y: Math.round(props.scene.height / 2) });
    setKeyboardGesture(null);
    setKeyboardCursorVisible(false);
    setKeyboardStatus(t("Board ready"));
    setLocalPings([]);
    keyboardMovePendingRef.current = false;
  }, [props.scene.id, props.scene.height, props.scene.width]);

  useEffect(() => {
    setKeyboardGesture(null);
    stroke.update(null);
    annotationMoveDraftRef.current = null;
    setAnnotationMoveDraft(null);
  }, [stroke, calibrationActive, props.readOnly, props.visionPreviewLabel, props.canUpdateAnnotations, props.annotationTool, props.fogBrushMode, props.drawing?.shape, props.drawing?.temporary,
    props.drawing?.surface, props.templateShape, props.scene.id, props.boardCurrentUserId]);

  useEffect(() => {
    if (keyboardGesture?.kind !== "template" || !props.templateBrush || props.readOnly || props.visionPreviewLabel) return;
    const area = aimArea(props.scene, props.templateBrush, keyboardGesture.points);
    if (area.radius <= 0) return;
    const targets = templateTargets(props.scene, { ...area, templateShape: props.templateShape }, tokens);
    const names = targets.slice(0, 4).map((token) => token.name).join(", ");
    setKeyboardStatus(t("{0} in area. {1} Enter places the template. Escape cancels.", targets.length, names));
  }, [keyboardGesture, props.scene, props.templateShape, props.templateBrush, props.readOnly, props.visionPreviewLabel, tokens]);

  useEffect(() => {
    if (!selectedViewportToken || keyboardGesture) return;
    setKeyboardCursor(tokenCenter(selectedViewportToken));
  }, [keyboardGesture, selectedViewportToken]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let frame = 0;
    const updateViewportSize = () => {
      if (!viewport.clientWidth || !viewport.clientHeight) return;
      const next = mapRoom(viewport);
      setViewportSize((current) => (current.width === next.width && current.height === next.height ? current : next));
    };
    updateViewportSize();
    const resizeObserver = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(updateViewportSize);
    });
    resizeObserver.observe(viewport);
    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    setTokenFrameOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const [tokenId, override] of Object.entries(current)) {
        const token = boardTokenById.get(tokenId);
        if (!token || !tokenFrameChanged(token, override)) {
          delete next[tokenId];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [boardTokenById]);

  // --- Map zoom, pan and token menu gestures ---------------------------------
  const [tokenMenu, setTokenMenu] = useState<{ tokenId: string; x: number; y: number } | null>(null);
  const tokenMenuOpenerRef = useRef<HTMLElement | null>(null);
  const closeTokenMenu = useCallback((restoreFocus = false) => {
    setTokenMenu(null);
    if (restoreFocus && tokenMenuOpenerRef.current?.isConnected) tokenMenuOpenerRef.current.focus({ preventScroll: true });
  }, []);
  /** Zoom last requested from the parent, quantised the same way the parent stores it. */
  const zoomRequestRef = useRef(props.zoom);
  /** Unquantised zoom, so many small trackpad or pinch deltas add up instead of rounding away. */
  const zoomPreciseRef = useRef(props.zoom);
  const zoomAnchorRef = useRef<ZoomAnchor | CameraAnchor | null>(null);
  const zoomAnchorReleaseTimerRef = useRef<number | undefined>(undefined);
  const skipTokenRecentreRef = useRef(false);
  const cameraScope = JSON.stringify([props.boardCurrentUserId, props.deviceSeat?.id, props.deviceSeat?.role, props.deviceSeat?.createdAt,
    props.scene.campaignId, props.scene.id, props.scene.createdAt, props.scene.backgroundAssetId, props.scene.width, props.scene.height]);
  const previousBoardLayoutRef = useRef<{ scope: string; zoom: number; board: BoardRect; scroll: MapScroll; viewport: SceneViewportSize } | null>(null);
  const onZoomByRef = useRef(props.onZoomBy);
  onZoomByRef.current = props.onZoomBy;
  const [touches] = useState(createMapTouches);
  const pinchFrameRef = useRef<number | undefined>(undefined);
  const secondaryPanRef = useRef<{ pointerId: number; start: ViewportPoint; startScrollLeft: number; startScrollTop: number; moved: boolean; tokenId?: string } | null>(null);

  function applyZoomAnchor(viewport: HTMLElement, board: HTMLElement, anchor: ZoomAnchor | CameraAnchor) {
    // The toolbar can move the viewport while a saved zoom is being restored.
    // Resolve its centre here, while wheel and pinch gestures stay under the pointer.
    const target = "center" in anchor ? { ...anchor, ...viewportCenter(viewport) } : anchor;
    const delta = anchorScrollDelta(board.getBoundingClientRect(), target);
    return applyScroll(viewport, { x: viewport.scrollLeft + delta.x, y: viewport.scrollTop + delta.y });
  }

  function applyScroll(viewport: HTMLElement, target: ViewportPoint): MapScroll {
    viewport.scrollLeft = target.x;
    viewport.scrollTop = target.y;
    return { target, applied: { x: viewport.scrollLeft, y: viewport.scrollTop } };
  }

  /** Zooms to `nextZoom` while keeping the anchored board point under its screen position. Uses refs only, so it is safe to call from long-lived listeners. */
  function requestZoom(nextZoom: number, anchor: ZoomAnchor | CameraAnchor) {
    zoomPreciseRef.current = Math.max(battleMapZoomMin, Math.min(battleMapZoomMax, nextZoom));
    const target = clampBattleMapZoom(zoomPreciseRef.current);
    zoomAnchorRef.current = anchor;
    // Zooming can add or remove scrollbars, which resizes the board again a frame
    // later. Hold the anchor briefly so that follow-up layout keeps the point too.
    window.clearTimeout(zoomAnchorReleaseTimerRef.current);
    zoomAnchorReleaseTimerRef.current = window.setTimeout(() => {
      zoomAnchorRef.current = null;
    }, zoomAnchorHoldMs);
    if (target === zoomRequestRef.current) {
      const viewport = viewportRef.current;
      const board = boardRef.current;
      if (viewport && board) {
        const scroll = applyZoomAnchor(viewport, board, anchor);
        if (previousBoardLayoutRef.current) previousBoardLayoutRef.current.scroll = scroll;
      }
      return;
    }
    const delta = target - zoomRequestRef.current;
    zoomRequestRef.current = target;
    skipTokenRecentreRef.current = true;
    onZoomByRef.current(delta);
  }

  useLayoutEffect(() => {
    zoomRequestRef.current = props.zoom;
    if (clampBattleMapZoom(zoomPreciseRef.current) !== props.zoom) zoomPreciseRef.current = props.zoom;
  }, [props.zoom]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const board = boardRef.current;
    if (!viewport || !board) return;
    if (previousBoardLayoutRef.current && previousBoardLayoutRef.current.scope !== cameraScope) {
      previousBoardLayoutRef.current = null;
      zoomAnchorRef.current = null;
      skipTokenRecentreRef.current = false;
    }
    const previous = previousBoardLayoutRef.current;
    const size = { width: viewport.clientWidth, height: viewport.clientHeight };
    if (!size.width || !size.height) return;
    const layout = { left: board.offsetLeft, top: board.offsetTop, width: board.offsetWidth, height: board.offsetHeight };
    const resized = previous && (previous.viewport.width !== size.width || previous.viewport.height !== size.height ||
      (previous.zoom === props.zoom && (previous.board.width !== layout.width || previous.board.height !== layout.height)));
    const current = { x: viewport.scrollLeft, y: viewport.scrollTop };
    let scroll = { target: current, applied: current };
    // After zoom has landed, a focus toggle or rotation changes the screen
    // position of the map centre. Keep its scene point, not the stale pointer.
    if (resized && previous.zoom === props.zoom) zoomAnchorRef.current = null;
    if (zoomAnchorRef.current) {
      scroll = applyZoomAnchor(viewport, board, zoomAnchorRef.current);
    } else if (previous && (resized || (previous.zoom !== props.zoom && !selectedViewportToken))) {
      scroll = applyScroll(viewport, scrollKeepingViewCentre(previous.board, layout, previous.scroll.target, previous.viewport, size));
    }
    previousBoardLayoutRef.current = { scope: cameraScope, zoom: props.zoom, board: layout, scroll, viewport: size };
  }, [boardDimensions.height, boardDimensions.width, viewportSize.width, viewportSize.height, props.zoom, cameraScope]);

  // Check canvas coverage only after zoom has anchored the viewport.
  const canvasLayers = useBoardCanvasLayers({
    enabled: mapRenderer === "canvas",
    motionPaused,
    viewportRef,
    boardRef,
    imageRef: mapImageRef,
    imageKey,
    scene: { width: props.scene.width, height: props.scene.height, lights: sceneLights },
    boardWidth: boardDimensions.width,
    boardHeight: boardDimensions.height
  });

  useEffect(() => {
    // React registers wheel listeners as passive, which cannot stop the page from scrolling or zooming.
    const viewport = viewportRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      const board = boardRef.current;
      if (!board || !wheelEventZoomsMap(event)) return;
      event.preventDefault();
      requestZoom(zoomPreciseRef.current * wheelZoomFactor(event.deltaY, event.deltaMode), zoomAnchorAt(board.getBoundingClientRect(), event.clientX, event.clientY));
    };
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheel);
  }, []);

  useEffect(() => {
    setTokenMenu(null);
  }, [props.scene.id, props.zoom, props.readOnly, props.actionPick]);

  function tokenButton(tokenId: string) {
    return boardRef.current?.querySelector<HTMLElement>(`[data-token-id="${CSS.escape(tokenId)}"]`) ?? null;
  }

  function openTokenMenu(tokenId: string, position: ViewportPoint, opener = tokenButton(tokenId)) {
    if (props.actionPick || props.readOnly || props.visionPreviewLabel || calibrationActive) return;
    tokenPointer.clear();
    tokenMenuOpenerRef.current = opener;
    setTokenMenu({ tokenId, x: position.x, y: position.y });
  }

  function cancelSinglePointerGestures(pointerId: number) {
    calibration?.cancel(pointerId);
    cancelSelectionBox(pointerId);
    cancelMapPan(pointerId);
    cancelTokenDrag(pointerId);
    cancelTokenResize(pointerId);
    if (stroke.snapshot()?.pointerId === pointerId) stroke.update(null);
    if (annotationMoveDraftRef.current?.pointerId === pointerId) {
      annotationMoveDraftRef.current = null;
      setAnnotationMoveDraft(null);
    }
  }

  function clearMapTouches() {
    if (pinchFrameRef.current !== undefined) window.cancelAnimationFrame(pinchFrameRef.current);
    pinchFrameRef.current = undefined;
    for (const id of touches.ids()) cancelSinglePointerGestures(id);
    touches.reset();
  }

  useEffect(() => {
    window.addEventListener("blur", clearMapTouches);
    return () => {
      window.removeEventListener("blur", clearMapTouches);
      window.clearTimeout(zoomAnchorReleaseTimerRef.current);
      if (pinchFrameRef.current !== undefined) window.cancelAnimationFrame(pinchFrameRef.current);
    };
  }, []);

  function applyPinch() {
    pinchFrameRef.current = undefined;
    const change = touches.sample(() => boardRef.current?.getBoundingClientRect(), zoomPreciseRef.current);
    if (change) requestZoom(change.zoom, change.anchor);
  }

  function placePing(point: VisionPoint) {
    showLocalPing(point);
    void mutationAction.runAction("Place ping", () => props.onAnnotationCreate("ping", [point]));
  }

  function guardViewportClick(event: React.MouseEvent<HTMLDivElement>) {
    // A token tap selects on pointerup. Opening its inspector can shift the
    // board before the browser sends a click, landing it on a different control.
    // A keyboard activation (detail 0) is always a separate action.
    const selected = pointerSelectedTokenRef.current;
    if (!event.detail) {
      pointerSelectedTokenRef.current = null;
      return;
    }
    if (touches.shared || (selected && (event.target as Element).closest<HTMLElement>("[data-token-id]")?.dataset.tokenId !== selected)) {
      pointerSelectedTokenRef.current = null;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // Run before individual board controls so a pinch always takes precedence.
  function handleViewportPointerDownCapture(event: ReactPointerEvent<HTMLDivElement>) {
    pointerSelectedTokenRef.current = null;
    if (props.tableSignals?.state().aim) { clearMapTouches(); return; }
    if (event.pointerType === "touch") {
      if (event.isPrimary) clearMapTouches();
      touches.begin(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!touches.shared) return;
      for (const id of touches.ids()) cancelSinglePointerGestures(id);
      if (pinchFrameRef.current !== undefined) window.cancelAnimationFrame(pinchFrameRef.current);
      applyPinch();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (touches.shared) clearMapTouches();
    if (event.button !== 2) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const tokenElement = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-token-id]") : null;
    secondaryPanRef.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      startScrollLeft: viewport.scrollLeft,
      startScrollTop: viewport.scrollTop,
      moved: false,
      tokenId: tokenElement?.dataset.tokenId
    };
    viewport.setPointerCapture(event.pointerId);
    event.stopPropagation();
  }

  function handleViewportPointerMoveCapture(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") {
      if (!touches.move(event.pointerId, { x: event.clientX, y: event.clientY })) return;
      // Browsers report one move per finger. Paint the pair together.
      pinchFrameRef.current ??= window.requestAnimationFrame(applyPinch);
      event.stopPropagation();
      return;
    }
    const pan = secondaryPanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const current = { x: event.clientX, y: event.clientY };
    if (!pan.moved && exceedsPanThreshold(pan.start, current)) {
      pan.moved = true;
      setMapPanning(true);
    }
    const viewport = viewportRef.current;
    if (pan.moved && viewport) {
      viewport.scrollLeft = pan.startScrollLeft - (current.x - pan.start.x);
      viewport.scrollTop = pan.startScrollTop - (current.y - pan.start.y);
    }
    event.stopPropagation();
  }

  function handleViewportPointerEndCapture(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    if (event.pointerType === "touch") {
      if (pinchFrameRef.current !== undefined) {
        window.cancelAnimationFrame(pinchFrameRef.current);
        if (!cancelled) applyPinch();
        pinchFrameRef.current = undefined;
      }
      const tap = touches.end(event.pointerId, { x: event.clientX, y: event.clientY }, cancelled);
      if (touches.shared) {
        event.preventDefault();
        event.stopPropagation();
      } else if (tap && !props.readOnly && props.annotationTool === "ping" && !calibrationActive) placePing(tap);
      return;
    }
    const pan = secondaryPanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    secondaryPanRef.current = null;
    if (pan.moved) setMapPanning(false);
    // A right-click that did not turn into a drag opens the token menu on release.
    else if (!cancelled && pan.tokenId) openTokenMenu(pan.tokenId, { x: event.clientX, y: event.clientY });
    event.stopPropagation();
  }

  const tokenMenuPresence = useInterfacePresence(tokenMenu !== null);
  const menuScope = props.scene.id + ":" + props.boardCurrentUserId;
  const authorSeat = props.deviceSeat?.userId === props.boardCurrentUserId ? props.deviceSeat : undefined;
  const departingMenu = useRef<{ position: NonNullable<typeof tokenMenu>; scope: string }>(undefined);
  useLayoutEffect(() => {
    if (tokenMenu) departingMenu.current = { position: tokenMenu, scope: menuScope };
  }, [tokenMenu, menuScope]);
  const menuPosition = tokenMenu ?? (tokenMenuPresence.mounted && departingMenu.current?.scope === menuScope ? departingMenu.current.position : undefined);
  const tokenMenuToken = menuPosition ? boardTokenById.get(menuPosition.tokenId) : undefined;
  const menuLamp = !props.readOnly && !props.visionPreviewLabel && lampAccess(props, tokenMenuToken, props.boardCurrentUserId, props.actors);
  const closePlanner = useCallback(() => planFor(undefined), [planFor]);
  const plannerToken = planner ? boardTokenById.get(planner) : undefined;
  const picking = Boolean(props.actionPick);
  const planningEnabled = !picking && !calibrationActive && !props.annotationTool && !props.fogBrushMode && !tokenMotion;
  const selectedMovers = planningEnabled && planningSelection(props, props.selectedTokenIds, boardTokenById);
  const planLabel = selectedMovers && selectedMovers.length > 1 ? t("Plan group move") : t("Plan move");
  const plannerRole = planningEnabled && planningSeat(props, plannerToken);
  const eligibleMovers = useMemo(() => plannerRole ? orderedActiveLayerTokens.filter((piece) => planningSeat(props, piece)) : [],
    [plannerRole, orderedActiveLayerTokens, props.actors, props.boardCurrentUserId, vision]);
  useEffect(() => { if (planner && !plannerRole) closePlanner(); }, [planner, plannerRole, closePlanner]);
  const findable = useMemo(() => findableTokens(props, orderedActiveLayerTokens), [orderedActiveLayerTokens,
    props.activeTokenLayer, props.boardCurrentUserId, props.canResizeToken, props.canUpdateAnnotations,
    props.readOnly, props.scene.id, props.vision, props.visionPreviewLabel]);
  const canFind = planningEnabled && findable.length > 0;

  const actionCount = [memory.button, selectedMovers, canFind, props.onSavePin, props.onSaveForeground,
    props.onLevelCommand && props.levelScenes].filter(Boolean).length;
  const hasBoardPrompt = doors.button || (props.onLevelCommand && vision?.levelOffers?.length);

  function findToken(token: Token, plan: boolean, action?: "return" | "zoom-only") {
    const viewport = viewportRef.current;
    if (!viewport || !canFind || !findable.includes(token)) return;
    if (plan && !planningSeat(props, token)) return;
    const { x, y } = tokenCenter(token);
    const rect = viewport.getBoundingClientRect();
    requestZoom(action === "return" ? props.zoom : finderZoom(props.scene, token, drawingPixel, props.zoom), {
      u: x / props.scene.width, v: y / props.scene.height,
      clientX: rect.left + viewport.clientWidth / 2,
      clientY: rect.top + viewport.clientHeight * (plan ? .35 : .5),
    });
    if (plan) planFor(token.id);
    else {
      // Zooming to the current selection must not replace a group or open the inspector.
      if (action !== "zoom-only") props.onSelect(token.id);
      tokenButton(token.id)?.focus({ preventScroll: true });
    }
  }

  useEffect(closePlanner, [closePlanner, menuScope, props.activeTokenLayer, props.readOnly, props.annotationTool, props.fogBrushMode]);

  const { currentKeyboardToken, currentRetryToken } = useStableHandlers({
    currentKeyboardToken: () => keyboardGesture ? undefined : selectedViewportToken,
    currentRetryToken: (id: string) => props.readOnly || tokenFrameOverrides[id] ? undefined : boardTokenById.get(id),
  });
  const {
    renderedTokenFrame, nudgeToken, startTokenDrag, moveTokenDrag, cancelTokenDrag, finishTokenDrag,
    startTokenResize, moveTokenResize, cancelTokenResize, finishTokenResize,
  } = tokenInteractions({
    props, tokens, tokenPointer, activeLayerTokenIds, selectedTokenIdSet, calibrationActive, movementLocks,
    tokenFrameOverrides, setTokenFrameOverrides, pointerSelectedTokenRef, keyboardMovePendingRef, keyboardMoveFrameRef,
    setKeyboardStatus, setKeyboardCursor, currentKeyboardToken, currentRetryToken, boardPoint, runAction: mutationAction.runAction,
  });

  useLayoutEffect(() => {
    clearMapTouches();
    tokenPointer.clear();
    pointerSelectedTokenRef.current = null;
  }, [tokenPointer, menuScope, picking, props.activeTokenLayer, props.readOnly, props.visionPreviewLabel, props.canMoveToken,
    props.canResizeToken, props.annotationTool, props.fogBrushMode, props.scene.width, props.scene.height, calibrationActive]);

  const frame = props.boardFrame;
  const cameraActive = !props.readOnly && !props.visionPreviewLabel;
  useImperativeHandle(props.frameCombatant, () => (id, fromInspector) => {
    const viewport = viewportRef.current;
    if (!cameraActive || frame || !props.liveMap || !props.combatActive || !viewport?.clientHeight || props.selectedTokenId !== id) return;
    // Only replace focus lost when the tracker closed. On-map initiative
    // buttons and any newer keyboard destination retain their focus.
    if (fromInspector && (document.activeElement === document.body || document.activeElement?.closest("#workspace-inspector[hidden]"))) {
      const target = selectedViewportToken && !selectedViewportToken.hidden && findable.includes(selectedViewportToken) ? tokenButton(id) : null;
      (target ?? boardRef.current)?.focus({ preventScroll: true });
    }
    const room = mapRoom(viewport);
    const view = combatantView(props.scene, findable, id, currentTurnTokenIdSet, room, battleMapBoardDimensions(props.scene, room, 1));
    if (!view) return;
    const rect = viewport.getBoundingClientRect();
    const style = getComputedStyle(viewport);
    requestZoom(view.zoom, {
      u: view.at.x / props.scene.width, v: view.at.y / props.scene.height,
      clientX: rect.left + viewport.clientWidth / 2,
      clientY: rect.top + (viewport.clientHeight + parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 2,
    });
  });
  const hero = useMemo(() => cameraActive && !frame && vision?.userId === props.boardCurrentUserId
    ? playerMapHero(props.scene, authorSeat, findable, actorById, selectedViewportToken)
    : undefined, [authorSeat, cameraActive, frame, vision, props.boardCurrentUserId, props.scene, findable, actorById, selectedViewportToken]);
  useMapCamera({
    scene: props.scene, boardRef, viewportRef, layoutRef: previousBoardLayoutRef, zoom: props.zoom, zoomRequestRef, requestZoom, skipTokenRecentreRef,
    table: cameraActive ? props.tableSignals : undefined,
    seat: cameraActive && !frame ? authorSeat : undefined,
    opening: (size) => {
      const fit = battleMapBoardDimensions(props.scene, viewportRef.current ? mapRoom(viewportRef.current, size.width, size.height) : size, 1);
      return openingVaultView(props.scene, authorSeat, size, fit, findable, actorById, selectedViewportToken)
        ?? (props.liveMap ? openingSelectionView(props.scene, authorSeat, size, fit, findable, selectedViewportToken) : undefined);
    },
  });
  const guidedZoom = useRef<{ scope: string; zoom: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const previous = guidedZoom.current;
    guidedZoom.current = undefined;
    if (!viewport || props.readOnly) return;
    if (!frame) {
      // Leaving a guided close-up shows the whole board. Keep any zoom
      // the player chose themselves while following the adventure.
      if (previous?.scope === cameraScope && previous.zoom === zoomRequestRef.current && previous.zoom !== 1) {
        onZoomByRef.current(1 - previous.zoom);
      }
      return;
    }
    const { left, top } = viewport.getBoundingClientRect();
    const size = { width: viewport.clientWidth, height: viewport.clientHeight };
    const target = frameOnBoard(frame, battleMapBoardDimensions(props.scene, mapRoom(viewport), 1), { left, top, ...size });
    if (target) {
      requestZoom(target.zoom, target.anchor);
      guidedZoom.current = { scope: cameraScope, zoom: zoomRequestRef.current };
    }
  }, [cameraScope, frame?.key, frame?.left, frame?.top, frame?.width, frame?.height, viewportSize.width, viewportSize.height, props.scene.id, props.readOnly]);

  // A vision packet can revoke sight before the campaign snapshot drops a
  // selected token. Its new coordinates must not pull the player's camera.
  const projectionHidesSelection = Boolean(authorSeat?.role === "player" && props.vision && selectedViewportToken && !findable.includes(selectedViewportToken));
  useEffect(() => scheduleTokenRecentre({
    selectedViewportToken: frame || zoomAnchorRef.current || projectionHidesSelection ? undefined : selectedViewportToken, tokenPointer, skipTokenRecentreRef, zoomAnchorRef, boardRef, viewportRef,
    scene: props.scene, zoom: props.zoom, keyboardMoveFrameRef, renderedTokenFrame, clock: window,
  }), [props.scene.height, props.scene.id, props.scene.width, props.zoom, projectionHidesSelection, selectedViewportToken?.id,
    selectedViewportToken?.x, selectedViewportToken?.y, selectedViewportToken?.width, selectedViewportToken?.height]);

  function boardPoint(clientX: number, clientY: number, options: { clamp?: boolean } = {}): VisionPoint | undefined {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return undefined;
    return scenePointFromClient(rect, props.scene, clientX, clientY, options);
  }

  function annotationDraftPoint(kind: ActiveAnnotationTool, clientX: number, clientY: number): VisionPoint | undefined {
    return boardPoint(clientX, clientY, { clamp: !isDistanceMeasurementTool(kind) && kind !== "template" });
  }

  function isClientPointInsideBoard(clientX: number, clientY: number): boolean {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return false;
    return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
  }

  function startMapPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (calibrationActive || props.fogBrushMode || props.annotationTool || (event.button !== 0 && event.button !== 1)) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    mapPanRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startScrollLeft: viewport.scrollLeft,
      startScrollTop: viewport.scrollTop,
      moved: false,
      clearSelectionOnClick: !picking && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.button === 0
    };
    setMapPanning(true);
    tokenPointer.clear();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveMapPan(clientX: number, clientY: number, pointerId: number): boolean {
    const current = mapPanRef.current;
    const viewport = viewportRef.current;
    if (!current || current.pointerId !== pointerId || !viewport) return false;
    const deltaX = clientX - current.startClientX;
    const deltaY = clientY - current.startClientY;
    viewport.scrollLeft = current.startScrollLeft - deltaX;
    viewport.scrollTop = current.startScrollTop - deltaY;
    if (!current.moved && Math.hypot(deltaX, deltaY) > 4) {
      mapPanRef.current = { ...current, moved: true };
    }
    return true;
  }

  function finishMapPan(pointerId: number): boolean {
    const current = mapPanRef.current;
    if (!current || current.pointerId !== pointerId) return false;
    mapPanRef.current = null;
    setMapPanning(false);
    if (!current.moved && current.clearSelectionOnClick) props.onClearSelection();
    return true;
  }

  function cancelMapPan(pointerId: number) {
    if (mapPanRef.current?.pointerId !== pointerId) return;
    mapPanRef.current = null;
    setMapPanning(false);
  }

  function startSelectionBox(event: ReactPointerEvent<HTMLDivElement>, point: VisionPoint) {
    if (calibrationActive || event.button !== 0) return;
    const next = {
      pointerId: event.pointerId,
      start: point,
      current: point,
      additive: event.shiftKey || event.ctrlKey || event.metaKey,
      moved: false
    };
    selectionBoxRef.current = next;
    setSelectionBox(next);
    tokenPointer.clear();
    mapPanRef.current = null;
    setMapPanning(false);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveSelectionBox(clientX: number, clientY: number, pointerId: number): boolean {
    const current = selectionBoxRef.current;
    if (!current || current.pointerId !== pointerId) return false;
    const point = boardPoint(clientX, clientY);
    if (!point) return true;
    const moved = current.moved || Math.hypot(point.x - current.start.x, point.y - current.start.y) > Math.max(4, props.scene.gridSize / 8);
    const next = { ...current, current: point, moved };
    selectionBoxRef.current = next;
    setSelectionBox(next);
    return true;
  }

  function finishSelectionBox(pointerId: number): boolean {
    const current = selectionBoxRef.current;
    if (!current || current.pointerId !== pointerId) return false;
    selectionBoxRef.current = null;
    setSelectionBox(null);
    if (!current.moved) {
      if (!current.additive) props.onClearSelection();
      return true;
    }
    const rect = selectionBoxRect(current);
    const selectedIds = orderedActiveLayerTokens.filter((token) => tokenIntersectsRect(token, rect)).map((token) => token.id);
    props.onSelectMany(selectedIds, { additive: current.additive });
    return true;
  }

  function cancelSelectionBox(pointerId: number) {
    if (selectionBoxRef.current?.pointerId !== pointerId) return;
    selectionBoxRef.current = null;
    setSelectionBox(null);
  }

  function eraseDrawing(point: VisionPoint) {
    if (props.drawing?.surface && props.canUpdateAnnotations) {
      void mutationAction.runAction("Erase terrain", () => props.onAnnotationCreate("drawing", [point]));
      return;
    }
    const erase = props.onEraseDrawing;
    if (!erase || !props.canUpdateAnnotations || props.drawing?.temporary) return;
    const target = drawingUnderPoint(props.scene, renderedAnnotations, point, drawingPixel);
    if (!target) { setKeyboardStatus(t("No saved drawing here")); return; }
    void mutationAction.runAction("Erase drawing", () => erase(target));
  }

  function updateStroke(event: ReactPointerEvent<HTMLDivElement>, phase: "preview" | "release"): boolean {
    const current = stroke.snapshot();
    if (!current || current.pointerId !== event.pointerId) return false;
    const { clientX, clientY } = event;
    const point = "mode" in current ? boardPoint(clientX, clientY) : annotationDraftPoint(current.kind, clientX, clientY);
    const next = strokeAt(current, point, props.scene.gridSize);
    if (phase === "preview") {
      stroke.update(next);
      return true;
    }
    stroke.update(null);
    const { points } = next;
    if ("mode" in next) {
      void mutationAction.runAction(`${next.mode === "reveal" ? "Reveal" : "Hide"} fog stroke`, () => props.onFogStroke(next.mode, points));
      return true;
    }
    const { kind } = next;
    if (kind === "ruler" && isClientPointInsideBoard(clientX, clientY)) ruler.current?.release(points, event.shiftKey);
    if (isTransientMeasurementTool(kind)) return true;
    if (kind === "drawing" && props.drawing?.shape === "eraser") {
      if (point && isClientPointInsideBoard(clientX, clientY)) eraseDrawing(point);
      return true;
    }
    const radius = kind === "template" && points.length >= 2 ? templateSpan(props.scene, props.templateShape, points[0]!, points[1]!) : undefined;
    void mutationAction.runAction(`Create ${titleCaseLabel(kind)}`, () => props.onAnnotationCreate(kind, points, radius));
    return true;
  }

  function startAnnotationMove(annotation: SceneAnnotation, point: VisionPoint | undefined, pointerId: number, mode: AnnotationMoveDraft["mode"], pointIndex?: number) {
    if (!point) return;
    const next = { annotationId: annotation.id, originalUpdatedAt: annotation.updatedAt, pointerId, mode, pointIndex,
      start: point, current: point, originalPoints: annotation.points, points: annotation.points, snapToGrid: annotation.snapToGrid };
    annotationMoveDraftRef.current = next;
    setAnnotationMoveDraft(next);
  }

  function moveAnnotationDraft(point: VisionPoint | undefined, pointerId: number) {
    const current = annotationMoveDraftRef.current;
    if (!current || current.pointerId !== pointerId || !point) return;
    const next = { ...current, current: point, points: editedAnnotationPoints(props.scene, current, point) };
    annotationMoveDraftRef.current = next;
    setAnnotationMoveDraft(next);
  }

  function finishAnnotationMove(pointerId: number) {
    const current = annotationMoveDraftRef.current;
    if (!current || current.pointerId !== pointerId) return;
    annotationMoveDraftRef.current = null;
    setAnnotationMoveDraft(null);
    const annotation = visibleAnnotations.find((item) => item.id === current.annotationId);
    if (!annotation) return;
    const unmoved = current.points.length === current.originalPoints.length && current.points.every((point, index) => point.x === current.originalPoints[index]!.x && point.y === current.originalPoints[index]!.y);
    if (unmoved) {
      // A click without movement selects the annotation (Delete removes it).
      // Token selection is released so Delete targets the annotation.
      props.onClearSelection();
      props.onSelectOverlay({ type: "annotation", id: annotation.id });
      return;
    }
    // Optimistic override holds the dropped position until the server
    // confirms it, so no snapshot in flight can rubber-band the shape.
    setAnnotationOverrides((overrides) => ({ ...overrides, [annotation.id]: current.points }));
    void mutationAction.runAction(`Move ${titleCaseLabel(annotation.kind)}`, async () => {
      try {
        await props.onAnnotationMove({ ...annotation, points: current.originalPoints,
          updatedAt: current.originalUpdatedAt ?? annotation.updatedAt }, current.points);
      } finally {
        // The callback applies the authoritative scene before resolving. Drop
        // this preview even if normalization changed it, but keep newer drags.
        setAnnotationOverrides((overrides) => {
          if (overrides[annotation.id] !== current.points) return overrides;
          const next = { ...overrides };
          delete next[annotation.id];
          return next;
        });
      }
    });
  }

  function editHandleFromKeyboard(event: ReactKeyboardEvent<HTMLButtonElement>, mark: SceneAnnotation, handle: ReturnType<typeof annotationEditHandles>[number]) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const draft = annotationMoveDraftRef.current;
    if (draft && draft.pointerId !== keyboardHandle) return;
    const delta = boardArrowDelta(event.key, props.scene, event.shiftKey && !mark.snapToGrid);
    if (!delta && event.key !== "Enter" && event.key !== " " && !(draft && event.key === "Escape")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      cancelSinglePointerGestures(keyboardHandle);
      setKeyboardStatus(t("Annotation edit cancelled"));
      return;
    }
    if (!draft) startAnnotationMove(mark, handle.point, keyboardHandle, handle.mode, handle.pointIndex);
    if (!delta) {
      finishAnnotationMove(keyboardHandle);
      return;
    }
    const cursor = movedKeyboardCursor(props.scene, draft?.current ?? handle.point, delta);
    moveAnnotationDraft(cursor, keyboardHandle);
    setKeyboardStatus(t("{0} at {1}, {2}. Enter saves. Escape cancels.", handle.label, Math.round(cursor.x), Math.round(cursor.y)));
  }

  function showLocalPing(point: VisionPoint): void {
    localPingSeqRef.current += 1;
    // Match the server echo, even if a large grid snaps far from the tap.
    const { x, y } = props.templateBrush?.snap && props.scene.gridType !== "gridless"
      ? snapScenePointToGrid(props.scene, point) : clampScenePoint(props.scene, point);
    const localPing = { id: localPingSeqRef.current, x, y };
    setLocalPings((current) => [...current.slice(-7), localPing]);
    window.setTimeout(() => setLocalPings((current) => current.filter((ping) => ping.id !== localPing.id)), pingAnnotationTtlSeconds * 1000);
  }

  function takeOverBoardWithPointer(event: ReactPointerEvent<HTMLDivElement>): void {
    if (picking) {
      // Keep pinch and pan available, but never start a drag or change the acting selection.
      event.stopPropagation();
      if (!(event.target as Element).closest("[data-action-target=true]")) startMapPan(event);
      return;
    }
    setKeyboardCursorVisible(false);
    if (!keyboardGesture) return;
    setKeyboardGesture(null);
    setKeyboardStatus(t("Keyboard board operation cancelled by pointer input"));
  }

  function activeKeyboardGestureKind(): KeyboardBoardGesture["kind"] | null {
    if (calibrationActive) return null;
    if (props.annotationTool) return props.annotationTool;
    if (props.fogBrushMode) return `fog-${props.fogBrushMode}`;
    return null;
  }

  function moveTokenFromKeyboard(token: Token, event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (calibrationActive || props.fogBrushMode || props.annotationTool || event.ctrlKey || event.metaKey || event.altKey) return;
    const delta = boardArrowDelta(event.key, props.scene, event.shiftKey);
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    if (!props.canMoveToken) {
      setKeyboardStatus(t("Token movement requires token.move permission"));
      return;
    }
    if (!activeLayerTokenIds.has(token.id)) {
      setKeyboardStatus(t("Switch to the {0} layer before moving {1}", tokenLayerLabel(tokenLayer(token)), token.name));
      return;
    }
    setKeyboardCursorVisible(true);
    if (keyboardMovePendingRef.current || mutationAction.operation?.kind === "pending") {
      setKeyboardStatus(t("Finish the current board update before moving again"));
      return;
    }

    nudgeToken(token, delta);
  }

  function handleBoardKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const gestureKind = activeKeyboardGestureKind();
    // Some browsers never emit contextmenu for these keys. Prefer the focused
    // piece, using the current selection only when the board itself has focus.
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      const opener = event.target;
      if (!(opener instanceof HTMLElement)) return;
      const tokenId = opener === event.currentTarget ? selectedViewportToken?.id : opener.dataset.tokenId;
      if (!tokenId) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || gestureKind || tokenMotion || secondaryPanRef.current) return;
      const rect = tokenButton(tokenId)?.getBoundingClientRect();
      if (rect) openTokenMenu(tokenId, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, opener);
      return;
    }
    const delta = boardArrowDelta(event.key, props.scene, event.shiftKey);
    if (gestureKind === "ruler" && ruler.current) {
      if (ruler.current.key(event.key, delta, event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === "Escape" && (keyboardGesture || keyboardCursorVisible)) {
      event.preventDefault();
      event.stopPropagation();
      setKeyboardGesture(null);
      setKeyboardCursorVisible(false);
      setKeyboardStatus(t("Keyboard board operation cancelled"));
      return;
    }

    if (delta && (gestureKind || calibration)) {
      event.preventDefault();
      event.stopPropagation();
      const nextCursor = movedKeyboardCursor(props.scene, keyboardCursor, delta);
      setKeyboardCursor(nextCursor);
      setKeyboardCursorVisible(true);
      setKeyboardGesture((current) => current ? movedKeyboardGesture(current, nextCursor) : current);
      setKeyboardStatus(t("Board cursor {0}, {1}", nextCursor.x, nextCursor.y));
      return;
    }

    if ((event.key !== "Enter" && event.key !== " ") || (!gestureKind && !calibration)) return;
    event.preventDefault();
    event.stopPropagation();
    setKeyboardCursorVisible(true);

    if (calibration && !gestureKind) {
      calibration.place(keyboardCursor);
      setKeyboardStatus(t("Calibration point placed at {0}, {1}", keyboardCursor.x, keyboardCursor.y));
      return;
    }
    if (!gestureKind) return;
    if (gestureKind === "drawing") {
      if (event.repeat) return;
      if (props.drawing?.shape === "eraser") { eraseDrawing(keyboardCursor); return; }
      if (props.drawing?.shape === "label") {
        void mutationAction.runAction("Place label", () => props.onAnnotationCreate("drawing", [keyboardCursor]));
        return;
      }
    }
    if (gestureKind === "ping") {
      showLocalPing(keyboardCursor);
      void mutationAction.runAction("Place keyboard ping", () => runAnnouncedSceneCanvasMutation(
        () => props.onAnnotationCreate("ping", [keyboardCursor]),
        setKeyboardStatus,
        { pending: "Placing ping...", success: `Ping placed at ${keyboardCursor.x}, ${keyboardCursor.y}`, failure: "Place keyboard ping failed" }
      ));
      return;
    }

    const current = keyboardGesture?.kind === gestureKind ? keyboardGesture : null;
    if (!current || current.complete) {
      setKeyboardGesture({ kind: gestureKind, points: [keyboardCursor] });
      setKeyboardStatus(`${isKeyboardFogGestureKind(gestureKind) ? "Fog stroke" : annotationToolLabel(gestureKind)} started; use arrow keys, then Enter to finish`);
      return;
    }
    const tapCircle = gestureKind === "template" && props.templateShape === "circle" && Number(props.templateBrush?.distance) > 0;
    if (current.points.length < 2 && !tapCircle) {
      setKeyboardStatus(t("Move the board cursor with an arrow key before finishing"));
      return;
    }

    if (isKeyboardFogGestureKind(current.kind)) {
      const mode = current.kind === "fog-reveal" ? "reveal" : "hide";
      setKeyboardGesture(null);
      const label = `${mode === "reveal" ? "Reveal" : "Hide"} fog with keyboard`;
      void mutationAction.runAction(label, () => runAnnouncedSceneCanvasMutation(
        () => props.onFogStroke(mode, current.points),
        setKeyboardStatus,
        { pending: `${label}...`, success: `${mode === "reveal" ? "Reveal" : "Hide"} fog stroke finished`, failure: `${label} failed` }
      ));
      return;
    }
    if (isTransientMeasurementTool(current.kind)) {
      const measurement = draftAnnotation({ pointerId: -1, kind: current.kind, points: current.points }, props.templateShape, props.scene);
      setKeyboardGesture({ ...current, complete: true });
      setKeyboardStatus(t("{0} measurement complete; Enter starts another, Escape closes it", annotationLabel(measurement, props.scene)));
      return;
    }

    const kind = current.kind;
    const radius = kind === "template" && current.points.length > 1 ? templateSpan(props.scene, props.templateShape, current.points[0]!, current.points[1]!) : undefined;
    setKeyboardGesture(null);
    const label = `Create ${titleCaseLabel(kind)} with keyboard`;
    void mutationAction.runAction(label, () => runAnnouncedSceneCanvasMutation(
      () => props.onAnnotationCreate(kind, current.points, radius),
      setKeyboardStatus,
      { pending: `${label}...`, success: `${annotationToolLabel(kind)} finished`, failure: `${label} failed` }
    ));
  }

  // Stable handler objects for the memoised tokens and structure handles. Each method runs against the latest committed render.
  const tokenHandlers = useStableHandlers<BoardTokenHandlers>({
    contextMenu(tokenId, event) {
      event.preventDefault();
      event.stopPropagation();
      // A mouse right-click opens the menu on release, so a right-drag can pan instead.
      // Keep native context-menu requests and long-press, but ignore an echo
      // of the shortcut so it cannot steal focus back from the open menu.
      if (event.nativeEvent.button === 2 || tokenMenu?.tokenId === tokenId) return;
      const rect = event.currentTarget.getBoundingClientRect();
      openTokenMenu(tokenId, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    },
    click(tokenId, event) {
      if (calibrationActive || props.readOnly) return;
      if (!activeLayerTokenIds.has(tokenId)) return;
      if (pointerSelectedTokenRef.current === tokenId) {
        pointerSelectedTokenRef.current = null;
        return;
      }
      props.onSelect(tokenId, { additive: event.shiftKey || event.ctrlKey || event.metaKey, preserveExisting: selectedTokenIdSet.has(tokenId) && props.selectedTokenIds.length > 1 });
    },
    keyDown(tokenId, event) {
      const token = boardTokenById.get(tokenId);
      if (token) moveTokenFromKeyboard(token, event);
    },
    pointerDown(tokenId, event) {
      setKeyboardCursorVisible(false);
      if (!activeLayerTokenIds.has(tokenId)) return;
      if (props.readOnly || calibrationActive || props.fogBrushMode || props.annotationTool) return;
      const token = boardTokenById.get(tokenId);
      if (token) startTokenDrag(token, event);
    },
    pointerMove(tokenId, event) {
      if (tokenPointer.drag?.tokenId !== tokenId || tokenPointer.drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      moveTokenDrag(event.clientX, event.clientY, event.pointerId);
    },
    pointerUp(tokenId, event) {
      if (tokenPointer.drag?.tokenId !== tokenId || tokenPointer.drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      finishTokenDrag(event.pointerId);
    },
    pointerCancel(tokenId, event) {
      if (tokenPointer.drag?.tokenId !== tokenId || tokenPointer.drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      cancelTokenDrag(event.pointerId);
    },
    lostPointerCapture(tokenId, event) {
      if (tokenPointer.drag?.tokenId === tokenId && tokenPointer.drag.pointerId === event.pointerId) cancelTokenDrag(event.pointerId);
    },
    resizePointerDown(tokenId, handleId, event) {
      // Touch hit testing can snap a press in the middle of a small token
      // to a nearby handle. Let a press on the body bubble to the drag handler.
      const corner = event.currentTarget;
      if (event.pointerType === "touch" && corner.ownerDocument.elementFromPoint(event.clientX, event.clientY) === corner.parentElement) return;
      event.stopPropagation();
      const token = boardTokenById.get(tokenId);
      if (token) startTokenResize(token, handleId as TokenResizeHandle, event);
    }
  });
  const structureHandlers = useStableHandlers<BoardStructureHandlers>({
    selectWall(wallId) {
      props.onClearSelection();
      props.onSelectOverlay({ type: "wall", id: wallId });
    },
    togglePortal(wallId, toggleLock) {
      const wall = props.scene.walls.find((entry) => entry.id === wallId);
      if (wall) void props.onTogglePortal(wall, toggleLock);
    },
    selectLight(lightId) {
      props.onClearSelection();
      props.onSelectOverlay({ type: "light", id: lightId });
    },
    setLightAnimation(lightId, animation) {
      props.onSetLightAnimation?.(lightId, animation);
    }
  });

  // Both actions remove the focused button. Let the next arrow key move the
  // current selection without pulling the camera back to an old selection.
  function resumeOnBoard(action: () => void) {
    return () => {
      const token = currentKeyboardToken();
      const button = token && tokenButton(token.id);
      (button ?? boardRef.current)?.focus({ preventScroll: true });
      action();
    };
  }

  return (<>
    <RetryableActionNotice
      operation={mutationAction.operation}
      onRetry={mutationAction.retryAction && resumeOnBoard(mutationAction.retryAction)}
      onDismiss={resumeOnBoard(mutationAction.clearAction)}
      className="scene-action-failure"
    />
    {props.actionPick && <div className="scene-canvas-tools action-map-pick" role="group" aria-label={t("Pick an action target")}>
      <strong role="status" title={props.actionPick.label}>{t("Pick a target · {0}", props.actionPick.label)}</strong>
      <button autoFocus className="primary-button" type="button" onClick={() => props.actionPick?.finish()}>{t("Cancel")}</button>
    </div>}
    <div
      ref={viewportRef}
      className={`scene-viewport ${mapPanning ? "panning" : ""}`}
      style={{ "--scene-aspect": String(Math.max(0.1, props.scene.width / Math.max(1, props.scene.height))) } as CSSProperties}
      data-zoomed-in={props.zoom > 1 || undefined}
      role="region"
      aria-label={t("{0} battle map viewport", props.scene.name)}
      onScroll={(event) => {
        const previous = previousBoardLayoutRef.current;
        const viewport = event.currentTarget;
        if (previous && previous.viewport.width === viewport.clientWidth && previous.viewport.height === viewport.clientHeight) {
          const applied = { x: viewport.scrollLeft, y: viewport.scrollTop };
          if (previous.scroll.applied.x !== applied.x || previous.scroll.applied.y !== applied.y) {
            zoomAnchorRef.current = null;
            previous.scroll = { target: afterMapPan(previous.scroll, applied), applied };
          }
        }
      }}
      onClickCapture={guardViewportClick}
      onDoubleClickCapture={guardViewportClick}
      onPointerDownCapture={handleViewportPointerDownCapture}
      onPointerMoveCapture={handleViewportPointerMoveCapture}
      onPointerUpCapture={(event) => handleViewportPointerEndCapture(event, false)}
      onPointerCancelCapture={(event) => handleViewportPointerEndCapture(event, true)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {pinSelection && <DeferredPanel label={t("Map pin")} compact>
        <ScenePinDialog key={props.scene.id} {...props} selection={pinSelection} onClose={() => selectPin(undefined)} />
      </DeferredPanel>}
      <p id={keyboardInstructionsId} className="sr-only">
        {picking ? t("Choose a highlighted token or press Tab and Enter. Escape cancels.") : props.readOnly ? t("Read-only player map. Scroll to zoom and drag to pan.") : t("Scroll to zoom the map and right-drag to pan it. Focus a movable token and use arrow keys to move it by one cell. Use Page Up and Page Down for the other hex directions. Hold Shift for one-pixel movement and press Shift+F10 for token actions. For measurement, drawing, fog, and calibration tools, focus the board, use arrow keys to position the cursor, Enter or Space to start and finish, and Escape to cancel.")}
        {measuringRoute && t(" Shift Enter pins a ruler waypoint. Backspace removes the last one.")}
        {props.onBoardImages && t(" Drop or paste an image to preview it before placing it.")}
      </p>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{keyboardStatus}</span>
      <div
        ref={boardRef}
        id={props.readOnly ? undefined : "table-battle-map"}
        data-agent-board-root={props.readOnly ? undefined : "true"}
        data-scene-id={props.scene.id}
        data-map-renderer={mapRenderer}
        data-show-token-names={showTokenNames || undefined}
        data-compact-geometry={compactGeometry || undefined}
        className={`scene-board ${!calibrationActive && (props.fogBrushMode || props.annotationTool) ? "brush-mode" : ""} ${calibrationActive ? "grid-calibration-mode" : ""} ${tokenMotion?.moving ? "token-drag-active" : ""} ${tokenMotion && !tokenMotion.moving ? "token-resize-active" : ""} ${selectionBox ? "token-selecting" : ""} ${dropActive ? "drop-active" : ""} ${mapPanning ? "map-panning" : ""}`}
        style={boardStyle}
        role="group"
        aria-label={`${props.scene.name} ${props.readOnly ? "read-only player map" : "interactive battle map"}`}
        aria-describedby={keyboardInstructionsId}
        aria-keyshortcuts={props.readOnly ? undefined : picking ? "Enter Space Escape" : "ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space Escape"}
        tabIndex={picking ? -1 : 0}
        onKeyDown={props.readOnly || picking ? undefined : handleBoardKeyDown}
        onPointerDownCapture={takeOverBoardWithPointer}
        onClickCapture={!picking ? undefined : (event) => {
          event.stopPropagation();
          const id = (event.target as Element).closest<HTMLElement>("[data-action-target=true]")?.dataset.tokenId;
          if (id) props.actionPick?.finish(id);
        }}
        {...boardDropEvents({
          enabled: !picking && !props.readOnly && !props.visionPreviewLabel && !calibrationActive && !props.fogBrushMode && !props.annotationTool,
          active: dropActive, setActive: setDropActive, point: boardPoint, contains: isClientPointInsideBoard,
          images: props.onBoardImages,
          pin: !picking && props.onSavePin ? (target, point) => selectPin({ kind: "add", target, point }) : undefined,
          token: props.canDropToken ? (payload, point) => {
            void mutationAction.runAction(`Place ${payload.name ?? "token"}`, () => props.onTokenDrop(payload, point));
          } : undefined
        })}
      onPointerDown={(event) => {
        const point = boardPoint(event.clientX, event.clientY);
        if (!point) return;
        if (props.readOnly) { startMapPan(event); return; }
        if (calibrationActive) return;
        if (!props.fogBrushMode && !props.annotationTool && (event.altKey || event.button === 1)) {
          startMapPan(event);
          return;
        }
        if (!props.annotationTool && !props.fogBrushMode) {
          if (event.pointerType === "touch") startMapPan(event);
          else startSelectionBox(event, point);
          return;
        }
        if (event.button !== 0 || stroke.snapshot()) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        tokenPointer.clear();
        const first = { pointerId: event.pointerId, points: [point] };
        if (props.annotationTool === "ping") {
          if (event.pointerType === "touch") touches.defer(event.pointerId, point);
          else placePing(point);
        } else if (props.annotationTool) {
          stroke.update({ ...first, kind: props.annotationTool });
        } else if (props.fogBrushMode) {
          stroke.update({ ...first, mode: props.fogBrushMode });
        }
      }}
      onPointerMove={(event) => {
        if (moveTokenResize(event.clientX, event.clientY, event.pointerId)) return;
        if (moveSelectionBox(event.clientX, event.clientY, event.pointerId)) return;
        if (moveMapPan(event.clientX, event.clientY, event.pointerId)) return;
        if (updateStroke(event, "preview")) return;
        if (annotationMoveDraftRef.current?.pointerId === event.pointerId) {
          moveAnnotationDraft(boardPoint(event.clientX, event.clientY), event.pointerId);
          return;
        }
        moveTokenDrag(event.clientX, event.clientY, event.pointerId);
      }}
      onPointerUp={(event) => {
        if (tokenPointer.resize?.pointerId === event.pointerId) {
          finishTokenResize(event.pointerId);
          return;
        }
        if (updateStroke(event, "release")) return;
        if (annotationMoveDraftRef.current?.pointerId === event.pointerId) {
          finishAnnotationMove(event.pointerId);
          return;
        }
        if (finishSelectionBox(event.pointerId)) return;
        if (finishMapPan(event.pointerId)) return;
        finishTokenDrag(event.pointerId);
      }}
      onPointerCancel={(event) => cancelSinglePointerGestures(event.pointerId)}
      onLostPointerCapture={(event) => cancelSinglePointerGestures(event.pointerId)}
    >
      {props.visionPreviewLabel && <div className="player-vision-preview-badge" role="status">{t("Player vision: {0}", props.visionPreviewLabel)}</div>}
      {props.backgroundAsset && (isMapVideoMimeType(props.backgroundAsset.mimeType)
        ? <span className="scene-map-media"><AnimatedMap key={props.backgroundAsset.id + (props.backgroundAsset.checksum ?? "")} asset={props.backgroundAsset} paused={motionPaused} /></span>
        : <img ref={mapImageRef} className="scene-map" key={imageKey} crossOrigin={mapCrossOrigin(mapUrl, baseUrl)} src={mapUrl} alt="" draggable={false} />)}
      {canvasLayers.mapCanvas}
      {props.scene.daylight && <DaylightTint daylight={props.scene.daylight} />}
      {isSceneWeather(props.scene.weather) && <SceneWeatherLayer {...props.scene.weather} width={props.scene.width} height={props.scene.height} paused={motionPaused} />}
      <ScenePinMarkers scene={props.scene} onOpen={props.pinJournals ? (id) => selectPin({ kind: "open", id }) : undefined} />
      {props.onSelectLevel && <SceneLevelMarkers scene={props.scene} />}
      {doors.markers}
      {calibration && <GridAlignmentSurface key={calibration.source} scene={props.scene} alignment={calibration} />}
      {showGridOverlay && (isProjectedGrid(props.scene.gridType) ? <ProjectedGridOverlay scene={props.scene} /> :
        <div
          className="grid-lines"
          style={{
            backgroundSize: `${(sceneGridSize(props.scene) / props.scene.width) * 100}% ${(sceneGridSize(props.scene) / props.scene.height) * 100}%`,
            backgroundPosition: `${sceneGridOrigin(props.scene).x / props.scene.width * boardDimensions.width}px ${sceneGridOrigin(props.scene).y / props.scene.height * boardDimensions.height}px`
          }}
        />
      )}
      {!props.readOnly && props.backgroundAsset && props.activeTokenLayer === "map" && !calibrationActive && !props.fogBrushMode && !props.annotationTool && (
        <button
          className={`scene-map-hitbox ${props.selectedAssetId === props.backgroundAsset.id ? "selected" : ""}`}
          type="button"
          aria-label={t("Select map background {0}", props.backgroundAsset.name)}
          aria-pressed={props.selectedAssetId === props.backgroundAsset.id}
          title={t("Select map background")}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onSelectBackgroundAsset(props.backgroundAsset!.id);
          }}
        />
      )}
      <BoardLightSources lights={sceneLights} width={props.scene.width} height={props.scene.height} />
      {props.combatZones?.length ? <LazyZoneMarks scene={props.scene} zones={props.combatZones} tokens={tokens} frame={renderedTokenFrame} motion={tokenMotion} still={motionPaused} /> : null}
      <BoardLightingLayer width={props.scene.width} height={props.scene.height} polygons={lightPolygons} lights={sceneLights} animateLamps={lampMotion && !motionPaused} />
      <BoardDarknessLayer
        width={props.scene.width}
        height={props.scene.height}
        present={darknessPolygons.length > 0}
        mundane={nonmagicalDarknessPolygons}
        magical={magicalDarknessPolygons}
        mundaneBypass={nonmagicalDarknessBypassPolygons}
        magicalBypass={magicalDarknessBypassPolygons}
        mundaneMaskId={mundaneDarknessMaskId}
        magicalMaskId={magicalDarknessMaskId}
      />
      <BoardDifficultTerrainLayer width={props.scene.width} height={props.scene.height} regions={difficultTerrain}
        cell={props.scene.gridSize} originX={props.scene.gridOrigin?.x} originY={props.scene.gridOrigin?.y} />
      <BoardAuras scene={props.scene} tokens={auraTokens} frame={renderedTokenFrame} selectedId={props.selectedTokenId} pixel={drawingPixel}
        motion={tokenMotion && auraTokens.some((token) => tokenMotion.includes(token.id)) ? tokenMotion : undefined} />
      <BoardWallLayer width={props.scene.width} height={props.scene.height} walls={sceneWalls}
        showSightDirections={props.canUpdateAnnotations && !props.readOnly && !props.visionPreviewLabel} />
      {(renderedAnnotations.length > 0 || localPings.length > 0) && (
        <svg className="annotation-layer" viewBox={`0 0 ${props.scene.width} ${props.scene.height}`} aria-label={t("Scene annotations")}>
          {renderedAnnotations.map((annotation) => (
            <SceneAnnotationShape key={annotation.id} annotation={annotation} scene={props.scene} pixel={drawingPixel}
              preview={annotationMoveDraft?.annotationId === annotation.id && !props.visionPreviewLabel && !props.readOnly ? tokens : undefined} />
          ))}
          {localPings.map((ping) => (
            <SceneAnnotationShape
              key={`local-ping-${ping.id}`}
              annotation={{
                id: `local-ping-${ping.id}`,
                sceneId: props.scene.id,
                kind: "ping",
                createdByUserId: props.boardCurrentUserId,
                points: [{ x: ping.x, y: ping.y }],
                color: annotationColor("ping"),
                createdAt: "",
                updatedAt: ""
              }}
              scene={props.scene}
            />
          ))}
        </svg>
      )}
      {props.tableSignals && !props.readOnly && <PartySketches key={"sketch:" + props.scene.id} scene={props.scene}
        table={props.tableSignals} pixel={drawingPixel} still={motionPaused} />}
      {!props.readOnly && !props.visionPreviewLabel && props.canUpdateAnnotations && !calibrationActive && !props.fogBrushMode && !props.annotationTool && renderedAnnotations.length > 0 && (
        <div className="annotation-handles" aria-label={t("Annotation drag handles")}>
          {renderedAnnotations.flatMap((annotation) =>
            annotationEditHandles(annotation).map((handle) => (
              <button
                key={`${annotation.id}-${handle.id}`}
                className={`annotation-drag-handle ${handle.mode === "point" ? "annotation-point-handle" : "annotation-move-handle"} ${props.selectedOverlay?.type === "annotation" && props.selectedOverlay.id === annotation.id ? "selected" : ""}`}
                type="button"
                style={{ left: `${(handle.point.x / props.scene.width) * 100}%`, top: `${(handle.point.y / props.scene.height) * 100}%` }}
                aria-label={t("{0} {1} annotation in {2}", handle.label, annotationToolLabel(annotation.kind), annotationGroupKey(annotation))}
                title={t("{0} {1} annotation · Drag or use arrows, Enter saves, Escape cancels. Click to select, Delete to remove.", handle.label, annotationToolLabel(annotation.kind))}
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Enter Escape"
                onKeyDown={(event) => editHandleFromKeyboard(event, annotation, handle)}
                onBlur={() => cancelSinglePointerGestures(keyboardHandle)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  tokenPointer.clear();
                  startAnnotationMove(annotation, boardPoint(event.clientX, event.clientY), event.pointerId, handle.mode, handle.pointIndex);
                }}
                onPointerMove={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  moveAnnotationDraft(boardPoint(event.clientX, event.clientY), event.pointerId);
                }}
                onPointerUp={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  finishAnnotationMove(event.pointerId);
                }}
                onPointerCancel={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelSinglePointerGestures(event.pointerId);
                }}
                onLostPointerCapture={(event) => cancelSinglePointerGestures(event.pointerId)}
              />
            ))
          )}
        </div>
      )}
      {!props.readOnly && !props.visionPreviewLabel && props.canUpdateAnnotations && !calibrationActive && !props.fogBrushMode && !props.annotationTool && (sceneWalls.length > 0 || sceneLights.length > 0) && (
        <BoardStructureHandles
          compact={compactGeometry}
          width={props.scene.width}
          height={props.scene.height}
          walls={sceneWalls}
          lights={sceneLights}
          selectedWallId={props.selectedOverlay?.type === "wall" ? props.selectedOverlay.id : undefined}
          selectedLightId={props.selectedOverlay?.type === "light" ? props.selectedOverlay.id : undefined}
          canAnimateLight={Boolean(props.onSetLightAnimation)}
          handlers={structureHandlers}
        />
      )}
      <SceneForegroundLayer width={props.scene.width} height={props.scene.height} tiles={props.scene.foregroundTiles}
        raised={vision?.foreground?.raisedTileIds} images={tokenImageAssets} fog={Boolean(vision?.fogActive)} editing={Boolean(props.onSaveForeground)} />
      {vision && (vision.strictVisibility || (vision.fogActive && props.scene.visibilityMode === "dynamic")) &&
        <DynamicVisibilityMask scene={props.scene} vision={vision} ground={memory.ground}
          art={memory.ground && props.backgroundAsset?.id === props.scene.backgroundAssetId && props.backgroundAsset?.mimeType.startsWith("image/") &&
            !props.backgroundAsset.image?.animated ? assetBlobUrl(props.backgroundAsset) : undefined} />}
      {vision?.fogActive && !vision.strictVisibility && props.scene.visibilityMode !== "dynamic" && (
        <BoardVisionMaskLayer width={props.scene.width} height={props.scene.height} maskId={maskId} revealed={revealedPolygons} hidden={hiddenPolygons} />
      )}
      {!props.readOnly && !measuringRoute && <BoardDraft
        pointer={stroke} keyboard={keyboardGesture} scene={props.scene} drawing={props.drawing}
        pixel={drawingPixel} annotations={renderedAnnotations} templateShape={props.templateShape}
        templateBrush={props.templateBrush} preview={props.visionPreviewLabel ? undefined : tokens}
      />}
      {!props.readOnly && !measuringRoute && keyboardCursorVisible && (
        <>
          <span
            className="keyboard-board-cursor"
            style={{ left: `${(keyboardCursor.x / props.scene.width) * 100}%`, top: `${(keyboardCursor.y / props.scene.height) * 100}%` }}
            aria-hidden="true"
          />
          <span className="keyboard-board-hint" aria-hidden="true">
            {activeKeyboardGestureKind() || calibration ? t("Arrows position - Enter starts/finishes - Esc cancels") : t("Arrows move token - Shift moves 1 px")}
          </span>
        </>
      )}
      {selectionBox && (() => {
        const rect = selectionBoxRect(selectionBox);
        return (
          <div
            className="token-selection-box"
            aria-hidden="true"
            style={{
              left: `${(rect.left / props.scene.width) * 100}%`,
              top: `${(rect.top / props.scene.height) * 100}%`,
              width: `${(rect.width / props.scene.width) * 100}%`,
              height: `${(rect.height / props.scene.height) * 100}%`
            }}
          />
        );
      })()}
      {paintedTokens.map((token) => {
        const position = tokenPosition(props.scene, renderedTokenFrame(token));
        const motion = tokenMotion?.includes(token.id) ? tokenMotion : undefined;
        const tokenImageAsset = token.imageAssetId ? tokenImageAssets.get(token.imageAssetId) : undefined;
        const selected = selectedTokenIdSet.has(token.id);
        const layer = tokenLayer(token);
        const activeLayerToken = activeLayerTokenIds.has(token.id);
        const canResize = !picking && props.canResizeToken && selected && activeLayerToken && !calibrationActive && !props.fogBrushMode && !props.annotationTool;
        const linkedActor = token.actorId ? actorById.get(token.actorId) : undefined;
        const tokenHpRatio = actorHealth(linkedActor)?.ratio;
        const showTokenVitals = tokenHpRatio !== undefined && canShowVitals(linkedActor, token, props.boardCurrentUserId, props.canSeeAllVitals);
        const tokenConditionEntries = [...(token.conditions ?? []).map((condition) => condition.name), ...(linkedActor ? actorConditionLabels(linkedActor) : [])];
        const auras = token.auras?.length ? displayAuras(props.scene, token) : undefined;
        const isCurrentTurn = currentTurnTokenIdSet.has(token.id);
        const isNextTurn = !isCurrentTurn && nextTurnTokenIdSet.has(token.id);
        return (
          <BoardToken
            key={token.id}
            id={token.id}
            name={token.name}
            layer={layer}
            layerLabel={tokenLayerLabel(layer)}
            activeLayer={activeLayerToken}
            actionTarget={props.actionPick?.targets.has(token.id)}
            disposition={token.disposition}
            glyph={summons.get(token.id)}
            imageUrl={tokenImageAsset ? assetBlobUrl(tokenImageAsset) : undefined}
            selected={selected}
            primarySelected={props.selectedTokenId === token.id}
            groupPrimary={props.selectedTokenId === token.id && selectedTokenIdSet.size > 1}
            targeted={Boolean(token.targetedByUserIds?.length)}
            auraCount={auras?.length ?? 0}
            auraDescription={auras?.map((aura) => auraLabel(props.scene, aura)).join(". ")}
            dragging={Boolean(motion?.moving)}
            motion={motion}
            turnState={isCurrentTurn ? "current" : isNextTurn ? "next" : undefined}
            {...position}
            rotation={token.rotation}
            elevation={token.elevation ?? 0}
            hpRatio={tokenHpRatio}
            showVitals={showTokenVitals}
            conditions={JSON.stringify(tokenConditionEntries)}
            readOnly={Boolean(props.readOnly)}
            canMove={props.canMoveToken}
            movementLocked={!props.readOnly && movementLocks.has(token.id)}
            calibrationActive={calibrationActive}
            describedBy={keyboardInstructionsId}
            resizeHandles={canResize ? tokenCornerResizeHandles : undefined}
            handlers={tokenHandlers}
          />
        );
      })}
      <TokenMoveDistances scene={props.scene} orderedTokens={orderedTokens} plannedIds={plannedIds} />
      <HitNumbers scene={props.scene} viewer={props.boardCurrentUserId} health={visibleHealth} landsIn={motionPaused ? undefined : props.tableSignals?.landsIn} />
      {props.tableSignals && <MomentWords scene={props.scene} table={props.tableSignals} still={motionPaused} />}
      {props.boardOverlay}
      {props.tableSignals && <MapEffects key={"effects:" + props.scene.id} table={props.tableSignals} scene={props.scene} still={motionPaused}/>}
      </div>
      {menuPosition && tokenMenuToken && createPortal(
        <TokenContextMenu
          tokenName={tokenMenuToken.name}
          position={menuPosition}
          closing={tokenMenuPresence.closing}
          onClose={closeTokenMenu}
          actions={tokenContextMenuActions({
            tokenName: tokenMenuToken.name,
            targeted: tokenMenuToken.targetedByUserIds?.includes(props.boardCurrentUserId) ?? false,
            nextLayerLabel: tokenLayerLabel(nextTokenLayer(tokenLayer(tokenMenuToken))),
            canTarget: Boolean(props.onTokenTarget),
            canChangeLayer: props.canUpdateTokenLayer,
            onPlanMove: planningEnabled && planningSeat(props, tokenMenuToken) ? () => planFor(tokenMenuToken.id) : undefined,
            lampLit: tokenMenuToken.lamp?.lit,
            onOpenLamp: menuLamp && (menuLamp === "editor" || tokenMenuToken.lamp?.angle !== 360)
              ? () => props.onOpenLamp?.(tokenMenuToken) : undefined,
            onSwitchLamp: menuLamp && tokenMenuToken.lamp && props.onSwitchLamp
              ? () => void mutationAction.runAction("Switch carried light", async () => { await props.onSwitchLamp?.(tokenMenuToken); }) : undefined,
            onShowInInspector: () => props.onInspectToken(tokenMenuToken.id),
            onToggleTarget: () => void mutationAction.runAction(`Update target mark on ${tokenMenuToken.name}`, async () => { await props.onTokenTarget?.(tokenMenuToken.id, !(tokenMenuToken.targetedByUserIds?.includes(props.boardCurrentUserId) ?? false)); }),
            onMoveToNextLayer: () => void mutationAction.runAction(`Move ${tokenMenuToken.name} to the next layer`, () => props.onTokenLayerCycle(tokenMenuToken))
          })}
        />,
        document.body
      )}
    </div>
    {measuringRoute && boardRef.current && <WaypointRuler ref={ruler}
      key={[menuScope, props.scene.backgroundAssetId, props.scene.width, props.scene.height, props.canShareRuler].join(":")}
      tokens={props.visionPreviewLabel ? undefined : paintedTokens} selected={props.selectedTokenId}
      seat={props.visionPreviewLabel ? undefined : authorSeat}
      scene={planned} board={boardRef.current} pixel={drawingPixel} pointer={stroke}
      origin={keyboardCursor} announce={setKeyboardStatus}
      table={props.canShareRuler && !props.visionPreviewLabel && props.tableSignals?.userId === props.boardCurrentUserId ? props.tableSignals : undefined} />}
    {plannerRole && plannerToken && boardRef.current && <DeferredPanel label={t("movement planner")}>
      <LazyMovementPlanner key={menuScope} board={boardRef.current} scene={planned}
        deviceSeat={props.deviceSeat}
        userId={props.boardCurrentUserId} actors={actorById} tokens={tokens}
        order={plannedIds} setOrder={setPlannedIds} eligible={eligibleMovers}
        vision={plannerRole === "player" ? vision : undefined} combatActive={props.combatActive}
        smallCells={props.scene.gridType === "gridless" || props.scene.gridSize / drawingPixel < 32}
        arrowDelta={boardArrowDelta} onPersist={props.onTokenMovePersist} onClose={closePlanner} />
    </DeferredPanel>}
    {!picking && !props.readOnly && Boolean(actionCount || hasBoardPrompt) && <BoardActions key={menuScope} crowded={actionCount > 2}>
      {doors.button}
      {props.onSavePin && <button className="ghost-button scene-pin-tools" type="button" aria-label={t("Place map pin")} title={t("Place map pin")} onClick={() => selectPin({ kind: "add" })}>
        <MapPin size={16} aria-hidden="true" /><span>{t("Place map pin")}</span>
      </button>}
      {props.onSaveForeground && <ForegroundTools key={props.scene.id + props.boardCurrentUserId} scene={props.scene} boardRef={boardRef}
        deviceSeat={authorSeat} images={tokenImageAssets} onSave={props.onSaveForeground} />}
      {props.onLevelCommand && <SceneLevelTools key={"levels:" + props.scene.id + ":" + props.boardCurrentUserId} {...props}
        deviceSeat={authorSeat} onLevelCommand={props.onLevelCommand} offers={vision?.levelOffers} />}
      {memory.button}
      {canFind && <TokenFinder key={menuScope + ":" + props.activeTokenLayer} seat={props} tokens={findable}
        selectedId={props.selectedTokenId} pixel={drawingPixel} onChoose={findToken} />}
      {selectedMovers && <button className="ghost-button movement-launch" type="button" aria-label={planLabel}
        title={selectedMovers.length > 1 ? t("Plan routes together for {0} pieces", selectedMovers.length) : t("Plan move for {0}", selectedViewportToken?.name)}
        onClick={() => setPlannedIds(selectedMovers)}><Footprints size={16} aria-hidden="true" /><span>{planLabel}</span></button>}
    </BoardActions>}
    {!picking && !frame && canFind && !plannerRole && !props.combatActive && props.zoom <= 1 && selectedViewportToken && findable.includes(selectedViewportToken) &&
      <button type="button" className="ghost-button map-active-area" aria-label={t("Zoom to {0}", selectedViewportToken.name)}
        title={t("Zoom to {0}", selectedViewportToken.name)} onClick={() => findToken(selectedViewportToken, false, "zoom-only")}>
        <ZoomIn size={17} aria-hidden="true" /><span>{selectedViewportToken.name}</span>
      </button>}
    {hero && canFind && !plannerRole && <BackToHero key={menuScope + ":" + hero.id} viewport={viewportRef} size={viewportSize} hero={hero}
      onReturn={() => findToken(hero, false, "return")} />}
    <ForegroundMessages key={props.scene.id + props.boardCurrentUserId} entries={vision?.foreground?.entries} readOnly={Boolean(props.readOnly)} />
  </>);
}


export function MapZoomControls(props: { zoom: number; compact?: boolean; onZoomOut(): void; onZoomIn(): void; onReset(): void }) {
  const atMinimum = props.zoom <= battleMapZoomMin;
  const atMaximum = props.zoom >= battleMapZoomMax;
  const hideSteps = useMedia("(max-width: 1040px) and (pointer: coarse), (max-width: 640px)");
  const fit = hideSteps && props.compact && props.zoom !== 1;
  const zoom = formatBattleMapZoom(props.zoom);
  const reset = t("Reset battle map zoom from {0}", zoom);
  return (
    <div className="map-zoom-control" role="group" data-zoomed={props.zoom !== 1 || undefined} aria-label={t("Battle map zoom controls")}>
      <button className="tool map-zoom-step" type="button" title={t("Zoom battle map out")} aria-label={t("Zoom battle map out")} onClick={props.onZoomOut} disabled={atMinimum}>
        <ZoomOut size={17} />
      </button>
      <button className="tool map-zoom-reset" type="button" title={t("Reset battle map zoom")} aria-label={fit ? t("Fit") + " · " + reset : reset} onClick={event => {
        // The compact reset button disappears once the board fits.
        // Hand keyboard focus back to the dock before the control goes away.
        if (hideSteps && event.currentTarget.matches(":focus-visible")) {
          event.currentTarget.closest(".map-layer-dock[data-collapsed]")?.querySelector<HTMLButtonElement>(".map-layer-dock-toggle")?.focus({ preventScroll: true });
        }
        props.onReset();
      }}>
        <span className={fit ? "map-zoom-value sr-only" : "map-zoom-value"} aria-live="polite">{zoom}</span>
        {fit ? <span className="map-fit-label" aria-hidden="true">{t("Fit")}</span> : <RefreshCw size={16} aria-hidden="true" />}
      </button>
      <button className="tool map-zoom-step" type="button" title={t("Zoom battle map in")} aria-label={t("Zoom battle map in")} onClick={props.onZoomIn} disabled={atMaximum}>
        <ZoomIn size={17} />
      </button>
    </div>
  );
}


export function MapSelectionStatus(props: { selectedCount: number; onClear(): void }) {
  return (
    <div className="map-selection-status" role="status" aria-label={t("Selected tokens")}>
      <span>{t("{0} selected", formatNumber(props.selectedCount))}</span>
      <button className="tool" type="button" title={t("Clear token selection")} aria-label={t("Clear token selection")} onClick={props.onClear}>
        <X size={16} />
      </button>
    </div>
  );
}


export function Toolbar(props: { onSelectTool: ToolAction; onCreateToken: ToolAction; onStartCombat: ToolAction; onRevealFog: ToolAction; onHideFog: ToolAction; onRevealFogPolygon: ToolAction; onToggleFogBrush(mode: FogMode): void; onToggleAnnotationTool(kind: ActiveAnnotationTool): void; onDeleteLatestAnnotation: ToolAction; onUndoScene: ToolAction; onUndoFog: ToolAction; onShowFogHistory: ToolAction; onMapMemory?: ToolAction; onSampleVisionPoint: ToolAction; onFogPresets?: ToolAction; onCyclePlayerVisionPreview: ToolAction; onEditGeometry?: ToolAction; onActionError(error: unknown): void; canCreateToken: boolean; canManageCombat: boolean; canRevealFog: boolean; canPreviewPlayerVision: boolean; playerVisionPreviewLabel?: string; activeFogBrushMode: FogMode | null; activeAnnotationTool: AnnotationTool; canUpdateScene: boolean; canAnnotate: boolean; canSketch?: boolean }) {
  const { ref: advancedToolsRef, close: closeAdvancedTools } = useBoardDisclosure<HTMLDetailsElement>();
  const [toolsHidden, setToolsHidden] = useState(() => initialStoredPanelFlag(mapToolsHiddenStorageKey, false));
  const toolsLabel = toolsHidden ? t("Show map tools") : t("Hide map tools");
  const toggleTools = () => {
    persistStoredPanelFlag(mapToolsHiddenStorageKey, !toolsHidden);
    setToolsHidden(!toolsHidden);
  };
  const runToolAction = (action: ToolAction, options: { closeAdvanced?: boolean } = {}) => {
    if (options.closeAdvanced) closeAdvancedTools();
    void Promise.resolve(action()).catch(props.onActionError);
  };

  return (
    <div className="toolbar" role="group" aria-label={t("Map tools")} data-tools-hidden={toolsHidden || undefined}>
      <button className={`map-tools-toggle${toolsHidden && (props.activeFogBrushMode || props.activeAnnotationTool) ? " active" : ""}`} type="button" aria-label={toolsLabel} title={toolsLabel} aria-expanded={!toolsHidden} onClick={toggleTools}>
        {toolsHidden ? <PencilRuler size={17} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
      </button>
      <div className="toolbar-group" role="group" aria-label={t("Select and place")}>
        <span className="tool-group-label" aria-hidden="true">{t("Table")}</span>
        <button className={`tool ${props.activeFogBrushMode || props.activeAnnotationTool ? "" : "active"}`} title={t("Select (V)")} data-tooltip="Select · V" aria-label={t("Select")} aria-pressed={!props.activeFogBrushMode && !props.activeAnnotationTool} onClick={() => runToolAction(props.onSelectTool)}>
          <Hand size={17} />
        </button>
        {props.canCreateToken && (
          <button className="tool tool-short-secondary" title={t("Add token")} data-tooltip="Add token" aria-label={t("Add token")} onClick={() => runToolAction(props.onCreateToken)}>
            <Plus size={17} />
          </button>
        )}
      </div>
      <div className="toolbar-group" role="group" aria-label={t("Measure and point")}>
        <span className="tool-group-label" aria-hidden="true">{t("Measure")}</span>
        <button className={`tool ${props.activeAnnotationTool === "ruler" ? "active" : ""}`} title={t("Ruler (R) · Drag to measure or tap to pin turns")} data-tooltip="Ruler · Tap turns or drag · R" aria-label={t("Ruler")} aria-pressed={props.activeAnnotationTool === "ruler"} onClick={() => props.onToggleAnnotationTool("ruler")} disabled={!props.canAnnotate}>
          <Ruler size={17} />
        </button>
        <button className={`tool tool-short-secondary ${props.activeAnnotationTool === "ping" ? "active" : ""}`} title={t("Ping - point everyone here (P)")} data-tooltip="Ping · P" aria-label={t("Ping")} aria-pressed={props.activeAnnotationTool === "ping"} onClick={() => props.onToggleAnnotationTool("ping")} disabled={!props.canAnnotate}>
          <MapPin size={17} />
        </button>
        {props.canSketch && !props.canUpdateScene && (
          <button className={`tool ${props.activeAnnotationTool === "drawing" ? "active" : ""}`} title={t("Party sketch (D)")} data-tooltip="Sketch · D" aria-label={t("Party sketch")}
            aria-pressed={props.activeAnnotationTool === "drawing"} onClick={() => props.onToggleAnnotationTool("drawing")}>
            <PencilLine size={17} />
          </button>
        )}
      </div>
      {(props.canRevealFog || props.canUpdateScene) && (
        <div className="toolbar-group" role="group" aria-label={t("Create and reveal")}>
          <span className="tool-group-label" aria-hidden="true">{t("Create")}</span>
          {props.canRevealFog && (
            <button className="tool tool-short-secondary" title={t("Reveal fog")} data-tooltip="Reveal fog" aria-label={t("Reveal fog")} onClick={() => runToolAction(props.onRevealFog)}>
              <Eye size={17} />
            </button>
          )}
          {props.canUpdateScene && (
            <>
              <button className={`tool tool-mobile-secondary ${props.activeAnnotationTool === "drawing" ? "active" : ""}`} title={t("Drawing (D)")} data-tooltip="Draw · D" aria-label={t("Drawing")} aria-pressed={props.activeAnnotationTool === "drawing"} onClick={() => props.onToggleAnnotationTool("drawing")}>
                <PencilLine size={17} />
              </button>
              <button className={`tool tool-mobile-secondary ${props.activeAnnotationTool === "template" ? "active" : ""}`} title={t("Area template (A)")} data-tooltip="Template · A" aria-label={t("Area template")} aria-pressed={props.activeAnnotationTool === "template"} onClick={() => props.onToggleAnnotationTool("template")}>
                <Shapes size={17} />
              </button>
            </>
          )}
        </div>
      )}
      {props.canUpdateScene && (
        <div className="toolbar-group toolbar-group-history" role="group" aria-label={t("Edit history")}>
          <span className="tool-group-label" aria-hidden="true">{t("History")}</span>
          <button className="tool tool-mobile-secondary" title={t("Undo scene edit")} data-tooltip="Undo scene edit" aria-label={t("Undo scene edit")} onClick={() => runToolAction(props.onUndoScene)}>
            <RotateCcw size={17} />
          </button>
        </div>
      )}
      {(props.canManageCombat || props.canRevealFog || props.canUpdateScene) && (
        <details ref={advancedToolsRef} className="tool-more">
          <summary className="tool" title={t("Advanced tools")} aria-label={t("Advanced tools")}>
            <Boxes size={17} /><span className="tool-more-label">{t("More")}</span>
          </summary>
          <div className="tool-more-panel" aria-label={t("Advanced table tools")}>
            <div className="tool-more-short">
              {props.canCreateToken && <button className="ghost-button" type="button" onClick={() => runToolAction(props.onCreateToken, { closeAdvanced: true })}>
                <Plus size={15} /> {t("Add token")}
              </button>}
              <button className="ghost-button" type="button" aria-pressed={props.activeAnnotationTool === "ping"} disabled={!props.canAnnotate}
                onClick={() => runToolAction(() => props.onToggleAnnotationTool("ping"), { closeAdvanced: true })}>
                <MapPin size={15} /> {t("Ping")}
              </button>
              {props.canRevealFog && <button className="ghost-button" type="button" onClick={() => runToolAction(props.onRevealFog, { closeAdvanced: true })}>
                <Eye size={15} /> {t("Reveal fog")}
              </button>}
            </div>
            <div className="tool-more-mobile-only">
              <div className="tool-more-heading">{t("Measure and mark")}</div>
              <button className={`ghost-button ${props.activeAnnotationTool === "measure-circle" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleAnnotationTool("measure-circle"), { closeAdvanced: true })} disabled={!props.canAnnotate}>
                <Circle size={15} /> {t("Measure circle")}
              </button>
              <button className={`ghost-button ${props.activeAnnotationTool === "measure-cone" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleAnnotationTool("measure-cone"), { closeAdvanced: true })} disabled={!props.canAnnotate}>
                <Triangle size={15} /> {t("Measure cone")}
              </button>
              {props.canUpdateScene && (
                <button className={`ghost-button tool-more-docked ${props.activeAnnotationTool === "drawing" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleAnnotationTool("drawing"), { closeAdvanced: true })}>
                  <PencilLine size={15} /> {t("Drawing")}
                </button>
              )}
              {props.canUpdateScene && (
                <button className={`ghost-button tool-more-docked ${props.activeAnnotationTool === "template" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleAnnotationTool("template"), { closeAdvanced: true })}>
                  <Shapes size={15} /> {t("Area template")}
                </button>
              )}
              {props.canUpdateScene && (
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onDeleteLatestAnnotation, { closeAdvanced: true })}>
                  <X size={15} /> {t("Delete annotation")}
                </button>
              )}
              {props.canUpdateScene && (
                <button className="ghost-button tool-more-docked" type="button" onClick={() => runToolAction(props.onUndoScene, { closeAdvanced: true })}>
                  <RotateCcw size={15} /> {t("Undo scene edit")}
                </button>
              )}
            </div>
            {props.canManageCombat && <div className="tool-more-heading">{t("Encounter")}</div>}
            {props.canManageCombat && (
              <button className="ghost-button" type="button" onClick={() => runToolAction(props.onStartCombat, { closeAdvanced: true })}>
                <Swords size={15} /> {t("Combat")}
              </button>
            )}
            {props.canRevealFog && (
              <>
                <div className="tool-more-heading">{t("Fog and vision")}</div>
                {props.onMapMemory && <button className="ghost-button" type="button" aria-haspopup="dialog"
                  onClick={() => runToolAction(props.onMapMemory!, { closeAdvanced: true })}>
                  <MapIcon size={15} /> {t("Map memory")}
                </button>}
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onHideFog, { closeAdvanced: true })}>
                  <Eraser size={15} /> {t("Hide fog")}
                </button>
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onRevealFogPolygon, { closeAdvanced: true })}>
                  <Pentagon size={15} /> {t("Polygon fog")}
                </button>
                <button className={`ghost-button ${props.activeFogBrushMode === "reveal" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleFogBrush("reveal"), { closeAdvanced: true })}>
                  <Paintbrush size={15} /> {t("Reveal brush")}
                </button>
                <button className={`ghost-button ${props.activeFogBrushMode === "hide" ? "active" : ""}`} type="button" onClick={() => runToolAction(() => props.onToggleFogBrush("hide"), { closeAdvanced: true })}>
                  <Eraser size={15} /> {t("Hide brush")}
                </button>
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onUndoFog, { closeAdvanced: true })}>
                  <RotateCcw size={15} /> {t("Undo fog")}
                </button>
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onShowFogHistory, { closeAdvanced: true })}>
                  <ScrollText size={15} /> {t("Fog history")}
                </button>
                <button className="ghost-button" type="button" onClick={() => runToolAction(props.onSampleVisionPoint, { closeAdvanced: true })}>
                  <Crosshair size={15} /> {t("Sample vision")}
                </button>
                {props.onFogPresets && <button className="ghost-button" type="button" aria-haspopup="dialog"
                  onClick={() => runToolAction(props.onFogPresets!, { closeAdvanced: true })}>
                  <Layers size={15} /> {t("Fog presets")}
                </button>}
              </>
            )}
            {props.canPreviewPlayerVision && (
              <>
                {!props.canRevealFog && <div className="tool-more-heading">{t("Fog and vision")}</div>}
                <button className={`ghost-button ${props.playerVisionPreviewLabel ? "active" : ""}`} type="button" aria-pressed={Boolean(props.playerVisionPreviewLabel)} onClick={() => runToolAction(props.onCyclePlayerVisionPreview, { closeAdvanced: true })}>
                  <Eye size={15} /> {props.playerVisionPreviewLabel ? t("Preview: {0}", props.playerVisionPreviewLabel) : t("Preview player view")}
                </button>
              </>
            )}
            {props.canUpdateScene && props.onEditGeometry && (
              <>
                <div className="tool-more-heading">{t("Scene building")}</div>
                <button className="ghost-button" type="button" aria-haspopup="dialog" onClick={() => runToolAction(props.onEditGeometry!, { closeAdvanced: true })}>
                  <BrickWall size={15} /> {t("Walls & lights")}
                </button>
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}


export function TabButton(props: { active: boolean; icon: React.ReactNode; label: string; tabId?: string; panelId?: string; onClick(): void }) {
  const moveFocus = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const tablist = event.currentTarget.closest('[role="tablist"]');
    const tabs = Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])') ?? []);
    const currentIndex = tabs.indexOf(event.currentTarget);
    if (currentIndex < 0 || tabs.length === 0) return;
    event.preventDefault();
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs[nextIndex]?.focus();
    tabs[nextIndex]?.click();
  };
  return (
    <button id={props.tabId} className={props.active ? "tab active" : "tab"} type="button" role="tab" aria-controls={props.panelId} aria-selected={props.active} tabIndex={props.active ? 0 : -1} title={props.label} onClick={props.onClick} onKeyDown={moveFocus}>
      {props.icon}
      {props.label}
    </button>
  );
}
