import type { ComponentProps } from "react";
import { SceneCanvas } from "./scene-canvas.js";

const noop = () => undefined;
const noMutation = async () => undefined;
const annotationLayers = { measurement: true, effects: true, drawings: true, notes: true };

type ReadOnlyBoardProps = Pick<ComponentProps<typeof SceneCanvas>,
  "scene" | "tokens" | "assets" | "actors" | "vision" | "boardOverlay" | "zoom" | "boardCurrentUserId" |
  "currentTurnTokenIds" | "nextTurnTokenIds" | "displayDimensions"> & { onZoomBy?(delta: number): void };

/** Both the player preview and the paired screen have the same read-only interaction boundary. */
export function ReadOnlyBoard(props: ReadOnlyBoardProps) {
  return <SceneCanvas {...props} readOnly onZoomBy={props.onZoomBy ?? noop}
    backgroundAsset={props.assets.find((asset) => asset.id === props.scene.backgroundAssetId)}
    canSeeAllVitals={false} selectedTokenId="" selectedTokenIds={[]} activeTokenLayer="player"
    fogBrushMode={null} annotationTool={null} templateShape="circle" visibleAnnotationLayers={annotationLayers}
    canDropToken={false} canMoveToken={false} canUpdateAnnotations={false} canResizeToken={false} canUpdateTokenLayer={false}
    onSelect={noop} onInspectToken={noop} onSelectMany={noop} onSelectBackgroundAsset={noop} onClearSelection={noop}
    onMoved={noMutation} onTokenMovePersist={noMutation} onTokenResizePersist={noMutation} onTokenResizeCommit={noop}
    onTokenLayerCycle={noMutation} onTokenDrop={noMutation} onFogStroke={noMutation} onAnnotationCreate={noMutation}
    onAnnotationMove={noMutation} onTogglePortal={noMutation} selectedOverlay={null} onSelectOverlay={noop} />;
}
