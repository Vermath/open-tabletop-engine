import { visionSenseBypassesAmbientDarkness } from "@open-tabletop/core";
import type { Scene, VisionSnapshot } from "@open-tabletop/core";
import { memo, useId } from "react";
import { FogChangeOverlay, polygonPoints as points } from "./board-layers.js";
import { RememberedMap, type RememberedGround } from "./scene-memory-view.js";

/** SVG composition matches isPointVisibleInSceneVision without exposing unlit map pixels. */
export const DynamicVisibilityMask = memo(function DynamicVisibilityMask({ scene, vision, ground, art }: {
  scene: Pick<Scene, "id" | "width" | "height" | "visibilityMode">;
  vision: VisionSnapshot;
  ground?: RememberedGround;
  art?: string;
}) {
  const id = useId().replace(/:/g, "");
  const dynamic = scene.visibilityMode === "dynamic";
  const polygons = vision.polygons.filter((polygon) => polygon.points.length >= 3);
  const sight = polygons.filter((polygon) => polygon.source === "token");
  const senses = sight.filter((polygon) => visionSenseBypassesAmbientDarkness(polygon.senseType));
  const lights = polygons.filter((polygon) => polygon.source === "light" && polygon.lightingEffect !== "darkness");
  const darkness = polygons.filter((polygon) => polygon.lightingEffect === "darkness");
  const magicalBypass = senses.filter((polygon) => polygon.senseType !== "darkvision");
  const hidden = polygons.filter((polygon) => polygon.source === "fog" && polygon.mode === "hide");
  const revealed = polygons.filter((polygon) => polygon.source === "fog" && polygon.mode !== "hide");
  const lightClipId = "dynamic-light-" + id;
  const darknessMaskId = "dynamic-darkness-" + id;
  const fogMaskId = "dynamic-fog-" + id;
  const bounds = { x: 0, y: 0, width: scene.width, height: scene.height };
  return <svg className="vision-mask-layer" data-visibility-mode={dynamic ? "dynamic" : "fog"} viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true">
    <defs>
      <clipPath id={lightClipId} clipPathUnits="userSpaceOnUse">
        {lights.map((polygon) => <polygon key={polygon.id} points={points(polygon)} />)}
      </clipPath>
      <mask id={darknessMaskId} maskUnits="userSpaceOnUse" {...bounds}>
        <rect {...bounds} fill="white" />
        {darkness.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="black" />)}
        {senses.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="white" />)}
        {darkness.filter((polygon) => polygon.magical).map((polygon) => <polygon key={`${polygon.id}-magical`} points={points(polygon)} fill="black" />)}
        {magicalBypass.map((polygon) => <polygon key={`${polygon.id}-bypass`} points={points(polygon)} fill="white" />)}
      </mask>
      <mask id={fogMaskId} maskUnits="userSpaceOnUse" {...bounds}>
        <rect {...bounds} fill="white" />
        <g mask={`url(#${darknessMaskId})`}>
          <g clipPath={dynamic ? `url(#${lightClipId})` : undefined}>
            {sight.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="black" />)}
            {!dynamic && !vision.fogActive && <rect {...bounds} fill="black" />}
            {!dynamic && revealed.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="black" />)}
          </g>
          {dynamic && senses.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="black" />)}
        </g>
        {hidden.map((polygon) => <polygon key={polygon.id} points={points(polygon)} fill="white" />)}
      </mask>
    </defs>
    <g mask={`url(#${fogMaskId})`}>
      <rect {...bounds} fill="#05080c" />
      {ground && <RememberedMap id={"memory-" + id} width={scene.width} height={scene.height} ground={ground} art={art} />}
    </g>
    {!dynamic && vision.fogActive && <FogChangeOverlay key={scene.id} width={scene.width} height={scene.height}
      maskId={fogMaskId} revealed={[...sight, ...revealed]} hidden={hidden} />}
  </svg>;
});
