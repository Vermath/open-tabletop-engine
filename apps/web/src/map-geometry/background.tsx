import {
  computeLightVisionPolygons, computeVisibilityPolygon, exceedsSceneVisionBudget, isMapVideoMimeType,
  isProjectedGrid, sceneGridOrigin, sceneGridSize, type MapAsset, type Scene,
} from "@open-tabletop/core";
import { memo, useId } from "react";
import { assetBlobUrl } from "../api.js";
import { AnimatedMap } from "../animated-map.js";
import { BoardLightingLayer, polygonPoints } from "../board-layers.js";
import { ProjectedGridOverlay } from "../projected-grid.js";
import type { Geometry } from "./edit.js";
import type { Point } from "./placement.js";

export const MapBackdrop = memo(function MapBackdrop({ scene, asset, grid }: { scene: Scene; asset?: MapAsset; grid: boolean }) {
  const size = sceneGridSize(scene);
  const origin = sceneGridOrigin(scene);
  const id = useId();
  return <>
    {asset && (isMapVideoMimeType(asset.mimeType) ? <AnimatedMap asset={asset} paused preview />
      : <img src={assetBlobUrl(asset)} alt="" draggable={false} />)}
    {grid && scene.gridType !== "gridless" && (isProjectedGrid(scene.gridType) ? <ProjectedGridOverlay scene={scene} preview />
      : <svg aria-hidden="true" className="grid-swatch" viewBox={`0 0 ${scene.width} ${scene.height}`}>
        <defs><pattern id={id} x={origin.x} y={origin.y} width={size} height={size} patternUnits="userSpaceOnUse">
          <path d={`M0,${size} V0 H${size}`} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </pattern></defs>
        <rect width="100%" height="100%" fill={"url(#" + id + ")"} />
      </svg>)}
  </>;
});

export const LightPreview = memo(function LightPreview({ scene, geometry }: { scene: Scene; geometry: Geometry }) {
  if (!geometry.lights.length || exceedsSceneVisionBudget(geometry.walls, geometry.lights, [])) return null;
  const map = { width: scene.width, height: scene.height, walls: geometry.walls };
  const polygons = geometry.lights.flatMap((light) => computeLightVisionPolygons(map, light));
  return <>
    <BoardLightingLayer width={scene.width} height={scene.height} polygons={polygons.filter((item) => item.lightingEffect !== "darkness")} lights={geometry.lights} />
    <svg aria-hidden="true" viewBox={`0 0 ${scene.width} ${scene.height}`}>
      {polygons.filter((item) => item.lightingEffect === "darkness").map((item) =>
        <polygon key={item.id} points={polygonPoints(item)} fill="var(--color-black)" fillOpacity={item.opacity} />)}
    </svg>
  </>;
});

/** Sight is a geometry probe. It deliberately ignores player state, fog
 * and darkness, so no synthetic player or persistent token is needed. */
export const SightPreview = memo(function SightPreview({ scene, geometry, source }: { scene: Scene; geometry: Geometry; source: Point }) {
  const { width, height } = scene;
  const visible = computeVisibilityPolygon({ width, height, walls: geometry.walls }, source, Math.hypot(width, height));
  const boundary = visible.map((p) => p.x + "," + p.y).join(" ");
  return <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="geometry-sight">
    <path d={`M0,0H${width}V${height}H0Z M${boundary}Z`} fillRule="evenodd" fill="var(--color-black)" fillOpacity=".76" />
    <polygon points={boundary} fill="var(--turn-next)" fillOpacity=".16" stroke="var(--turn-next)" vectorEffect="non-scaling-stroke" />
  </svg>;
})
