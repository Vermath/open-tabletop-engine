import { useId, useMemo } from "react";
import { gridCellAt, gridCellCenter, gridCellDistance, gridMetrics, gridPathLength, isHexGrid, isProjectedGrid, sceneGridOrigin, sceneGridSize, type Scene, type SceneAnnotation, type VisionPoint } from "@open-tabletop/core";

type Grid = Pick<Scene, "gridType" | "gridSize" | "gridOrigin">;

export function projectedCellCorners(grid: Grid) {
  const { width: w, height: h } = gridMetrics(grid);
  if (grid.gridType === "hex-pointy") return [[.5, 0], [1, .25], [1, .75], [.5, 1], [0, .75], [0, .25]].map(([x, y]) => [x! * w, y! * h]);
  if (grid.gridType === "hex-flat") return [[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]].map(([x, y]) => [x! * w, y! * h]);
  return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
}

/** One repeating tile even when there are millions of cells. */
export function ProjectedGridOverlay({ scene, preview = false }: {
  scene: Grid & Pick<Scene, "width" | "height">;
  preview?: boolean;
}) {
  const id = "grid-" + useId().replace(/:/g, "");
  const { width: w, height: h, repeat } = gridMetrics(scene);
  const { x, y } = sceneGridOrigin(scene);
  const pointy = scene.gridType === "hex-pointy";
  const flat = scene.gridType === "hex-flat";
  const tail = pointy ? ` M${w/2},${h}v${h/2}` : flat ? ` M${w},${h/2}h${w/2}` : "";
  return (
    <svg className={preview ? "grid-swatch" : "grid-lines projected-grid"} data-grid={scene.gridType} width="100%" height="100%"
      style={{ backgroundImage: "none" }} viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id={id} width={repeat.x} height={repeat.y} patternTransform={`translate(${x} ${y})`} patternUnits="userSpaceOnUse">
          <path d={"M" + projectedCellCorners(scene).join("L") + "Z" + tail} fill="none" stroke={preview ? "currentColor" : "var(--paper)"}
            opacity={preview ? .8 : .32} strokeWidth={preview ? 1.25 : 1} vectorEffect="non-scaling-stroke" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

export function templateSpan(scene: Grid | undefined, shape: SceneAnnotation["templateShape"], start: VisionPoint, end: VisionPoint): number {
  return scene && isProjectedGrid(scene.gridType) && (shape ?? "circle") === "circle"
    ? gridPathLength(scene, start, end)
    : Math.round(Math.hypot(end.x - start.x, end.y - start.y));
}

/** Match server center-cell targeting. At great ranges use the continuous
 * hull instead of enumerating an unbounded number of off-screen hexes. */
export function ProjectedArea({ scene, start, radius }: { scene: Grid; start: VisionPoint; radius: number }) {
  const cell = gridCellAt(scene, start);
  const center = gridCellCenter(scene, cell);
  const { width, height } = gridMetrics(scene);
  const range = radius / sceneGridSize(scene);
  const limit = Math.floor(range + 1e-8);
  const path = useMemo(() => {
    if (limit > 16) return "";
    const offsets = projectedCellCorners(scene).map(([x, y]) => [x! - width / 2, y! - height / 2] as const);
    const cells: string[] = [];
    for (let q = -limit; q <= limit; q++) {
      for (let r = -limit; r <= limit; r++) {
        const other = { q: q + cell.q, r: r + cell.r };
        if (gridCellDistance(scene, cell, other) > range + 1e-8) continue;
        const position = gridCellCenter(scene, other);
        cells.push("M" + offsets.map(([x, y]) => `${position.x + x},${position.y + y}`).join("L") + "Z");
      }
    }
    return cells.join("");
  }, [cell.q, cell.r, scene.gridOrigin?.x, scene.gridOrigin?.y, scene.gridType, scene.gridSize, range]);
  if (path) return <path className="projected-template" d={path} fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeOpacity=".55" strokeWidth={1} />;
  if (!isHexGrid(scene.gridType)) {
    return <ellipse cx={center.x} cy={center.y} rx={width * range / Math.SQRT2} ry={height * range / Math.SQRT2}
      fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth={2} />;
  }
  const points = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]].map(([q, r]) => {
    const point = gridCellCenter(scene, { q: cell.q + q! * limit, r: cell.r + r! * limit });
    return `${point.x},${point.y}`;
  });
  return <polygon points={points.join(" ")} />;
}
