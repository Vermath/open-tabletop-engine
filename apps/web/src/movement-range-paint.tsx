import { gridMetrics, isProjectedGrid, type FollowerRoute, type MovementRange, type MovementRoute, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { useId, useMemo } from "react";
import { projectedCellCorners } from "./projected-grid.js";

const px = (n: number) => Math.round(n * 100) / 100;

/** Combine all cells in each band into one path. Pointer movement only
 * changes the short route, even on a large map. */
export function movementBands(field: MovementRange, budget: number) {
  const { grid, reachable } = field;
  const { width, height } = gridMetrics(grid);
  const corners = isProjectedGrid(grid.gridType) ? projectedCellCorners(grid) :
    [[0, 0], [width, 0], [width, height], [0, height]];
  const offsets = corners.map(([x, y]) => [(x! - width / 2) * 0.93, (y! - height / 2) * 0.93] as const);
  const walk: string[] = [], dash: string[] = [], difficult: string[] = [];
  for (const { center, cost, difficult: slow } of reachable) {
    const cell = "M" + offsets.map(([x, y]) => px(center.x + x) + "," + px(center.y + y)).join("L") + "Z";
    (cost > budget ? dash : walk).push(cell);
    if (slow) difficult.push(cell);
  }
  return { walk: walk.join(""), dash: dash.join(""), difficult: difficult.join("") };
}

interface PreviewProps {
  scene: Scene;
  token: Token;
  field: MovementRange;
  route?: MovementRoute;
  cursor?: VisionPoint;
  via: VisionPoint[];
  budget: number;
  chosen: boolean;
  followers?: FollowerRoute[];
  warnings?: readonly { from: VisionPoint; to: VisionPoint }[];
}

export function MovementRangePaint({ scene, token, field, route, via, cursor, budget, chosen, followers = [], warnings = [] }: PreviewProps) {
  const bands = useMemo(() => movementBands(field, budget), [field, budget]);
  const stripes = "terrain-" + useId().replace(/:/g, "");
  const points = (route ?? field.prefix).points;
  const line = points.map(({ x, y }) => px(x) + "," + px(y)).join(" ");
  const end = points.at(-1)!;
  const r = Math.min(token.width, token.height, field.grid.gridSize) / 2;
  return <svg className="movement-range-paint" aria-hidden="true" viewBox={"0 0 " + scene.width + " " + scene.height} preserveAspectRatio="none">
    <defs>
      <pattern id={stripes} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
        <path d="M1 0V8" stroke="var(--brass)" strokeWidth={3} />
      </pattern>
    </defs>
    <path className="movement-band" d={bands.walk} />
    {bands.dash && <path className="movement-band dash" d={bands.dash} />}
    {bands.difficult && <path d={bands.difficult} fill={"url(#" + stripes + ")"} opacity=".6" />}
    {followers.map(({ token: piece, route: path }) => path && path.points.length > 1 && <g className="movement-route movement-follower"
      key={piece.id} data-selected={chosen}>
      <polyline points={path.points.map(({ x, y }) => px(x) + "," + px(y)).join(" ")}
        stroke="var(--teal)" strokeWidth={2.5} strokeDasharray="5 4" />
    </g>)}
    {points.length > 1 && <g className="movement-route" data-selected={chosen}>
      <polyline points={line} stroke="var(--color-black)" strokeOpacity=".78" strokeWidth={5} />
      <polyline points={line} stroke="var(--paper)" strokeWidth={2.75} />
      {points.slice(1, -1).map(({ x, y }, index) => <circle key={index} cx={x} cy={y} r={r * .13} />)}
    </g>}
    {warnings.map(({ from, to }, index) => <g className="movement-exit" key={index}>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--red)" strokeWidth={4} vectorEffect="non-scaling-stroke" />
      <circle cx={(from.x + to.x) / 2} cy={(from.y + to.y) / 2} r={r * .36} fill="var(--red)" stroke="var(--color-black)" />
      <text x={(from.x + to.x) / 2} y={(from.y + to.y) / 2} fill="var(--color-black)" fontSize={r * .58} fontWeight="bold" textAnchor="middle" dominantBaseline="central">!</text>
    </g>)}
    {via.map(({ x, y }, index) => <g key={index} transform={"translate(" + x + " " + y + ")"}>
      <circle r={r * .48} stroke="var(--color-black)" fill="var(--brass)" />
      <text fill="var(--color-black)" textAnchor="middle" dominantBaseline="central" fontSize={r * .65} fontWeight="bold">{index + 1}</text>
    </g>)}
    {route && followers.length > 0 && [{ token, route }, ...followers].map(({ token: piece, route: path }, index) => {
      if (!path) return null;
      const point = path.points.at(-1)!;
      const size = .45 * Math.min(piece.width, piece.height);
      return <g key={piece.id} className="movement-group-end" transform={`translate(${point.x} ${point.y})`}>
        <ellipse rx={piece.width * .45} ry={piece.height * .45} fill={index ? "var(--teal)" : "var(--brass)"}
          stroke="var(--color-black)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        <text fill="var(--color-black)" fontSize={size} fontWeight="bold" textAnchor="middle" dominantBaseline="central">{index + 1}</text>
      </g>;
    })}
    {route && !followers.length && <g className="movement-endpoint" transform={"translate(" + end.x + " " + end.y + ")"}>
      <ellipse rx={token.width * .45} ry={token.height * .45} strokeWidth={2.5} />
      <circle r={r * .15} />
    </g>}
    {cursor && !route && <path d={"M" + (cursor.x - r / 3) + " " + (cursor.y - r / 3) + "l" + r * 2 / 3 + " " + r * 2 / 3 +
      "m0 " + -r * 2 / 3 + "l" + -r * 2 / 3 + " " + r * 2 / 3} stroke="var(--red)" vectorEffect="non-scaling-stroke" strokeWidth={3} />}
  </svg>;
}
