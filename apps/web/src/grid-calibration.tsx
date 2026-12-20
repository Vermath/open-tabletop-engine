import { gridMetrics, isProjectedGrid, type GridType, type MapAsset, type Scene, type VisionPoint } from "@open-tabletop/core";
import { canTraceImage } from "./map-trace/frame.js";
import { FindPrintedGrid } from "./map-trace/find-grid.js";
import { gridLabels } from "./scene-grid-fields.js";
import { Check, Crosshair, RotateCcw, X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatNumber } from "./sheet-format.js";

export interface GridCalibrationResult {
  distance: number;
  cellsBetween: number;
  gridSize: number;
  gridOrigin: VisionPoint;
}

export function gridCalibrationResult(points: VisionPoint[], cellsBetween: number, gridType: GridType = "square"): GridCalibrationResult | undefined {
  if (points.length !== 2 || !Number.isFinite(cellsBetween) || cellsBetween <= 0) return undefined;
  const [start, end] = points;
  if (!start || !end) return undefined;
  const deltaX = Math.abs(end.x - start.x);
  const deltaY = Math.abs(end.y - start.y);
  if (gridType === "gridless") return undefined;
  if (isProjectedGrid(gridType) && (gridType === "hex-flat" ? deltaY <= deltaX : deltaX <= deltaY)) return undefined;
  // Use a single unambiguous axis, never an arbitrary diagonal.
  if (Math.min(deltaX, deltaY) > Math.max(2, Math.max(deltaX, deltaY) * 0.03)) return undefined;
  const distance = Math.max(deltaX, deltaY);
  if (!Number.isFinite(distance) || distance < 2) return undefined;
  const gridSize = Math.max(1, Math.round((distance / cellsBetween) * 100) / 100);
  if (gridSize > 10000) return undefined;
  if (isProjectedGrid(gridType)) {
    const { width, height } = gridMetrics({ gridType, gridSize });
    return { distance, cellsBetween, gridSize, gridOrigin: { x: start.x - width / 2, y: start.y - height / 2 } };
  }
  const offset = (coordinate: number) => Math.round(((coordinate % gridSize + gridSize) % gridSize) * 100) / 100;
  return { distance, cellsBetween, gridSize, gridOrigin: { x: offset(start.x), y: offset(start.y) } };
}

export function appendGridCalibrationPoint(points: VisionPoint[], point: VisionPoint): VisionPoint[] {
  const rounded = { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100 };
  return points.length >= 2 ? [rounded] : [...points, rounded];
}

export function GridCalibrationPanel(props: {
  scene: Scene;
  asset?: MapAsset;
  points: VisionPoint[];
  onPointsChange(points: VisionPoint[]): void;
  onApply(result: GridCalibrationResult): Promise<void>;
  onClose(): void;
}) {
  const [cellsBetween, setCellsBetween] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { gridType } = props.scene;
  const projected = isProjectedGrid(gridType);
  const axis = gridType === "hex-flat" ? "column" : "row";
  const result = useMemo(() => gridCalibrationResult(props.points, Number(cellsBetween), gridType), [cellsBetween, props.points, gridType]);

  function updatePoint(index: number, axis: "x" | "y", value: string) {
    const coordinate = Number(value);
    if (!Number.isFinite(coordinate)) return;
    const fallback = index === 0 ? { x: 0, y: 0 } : gridType === "hex-flat" ? { x: 0, y: props.scene.gridSize } : { x: props.scene.gridSize, y: 0 };
    const next = [...props.points];
    next[index] = { ...(next[index] ?? fallback), [axis]: coordinate };
    props.onPointsChange(next.slice(0, 2));
  }

  async function apply() {
    if (!result || busy) return;
    setBusy(true);
    setError("");
    try {
      await props.onApply(result);
      props.onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid-calibration-panel" aria-labelledby="grid-calibration-title">
      <header className="operator-heading">
        <div>
          <div className="section-title">Grid calibration</div>
          <h2 id="grid-calibration-title">Match the map grid</h2>
        </div>
        <button className="icon-button" type="button" aria-label="Close grid calibration" disabled={busy} onClick={props.onClose}><X size={15} /></button>
      </header>
      <p><Crosshair size={14} aria-hidden="true" /> {projected
        ? `Select two cell centers in the same ${axis}. Count steps along that ${axis}, skipping staggered cells. The first center anchors the grid.`
        : "Select two grid intersections on the same row or column, then enter how many cells lie between them. The first intersection anchors the grid."}</p>
      <div className="grid-calibration-coordinates">
        {[0, 1].map((index) => (
          <fieldset key={index}>
            <legend>{index === 0 ? "First" : "Second"} {projected ? "center" : "intersection"}</legend>
            <label><span>X</span><input aria-label={`${index === 0 ? "First" : "Second"} calibration point X`} type="number" value={props.points[index]?.x ?? ""} onChange={(event) => updatePoint(index, "x", event.target.value)} /></label>
            <label><span>Y</span><input aria-label={`${index === 0 ? "First" : "Second"} calibration point Y`} type="number" value={props.points[index]?.y ?? ""} onChange={(event) => updatePoint(index, "y", event.target.value)} /></label>
          </fieldset>
        ))}
      </div>
      <label className="grid-calibration-cell-count">
        <span>{projected ? "Steps between centers" : "Cells between lines"}</span>
        <input aria-label="Grid cells between calibration points" type="number" min={1} step={1} value={cellsBetween} onChange={(event) => setCellsBetween(event.target.value)} />
      </label>
      <div className="grid-calibration-review" role="status" aria-live="polite">
        {result ? (
          <>
            <span>Measured {formatNumber(result.distance)} scene pixels</span>
            <strong>Recommended grid: {formatNumber(result.gridSize)} px</strong>
            <span>Grid origin: {formatNumber(result.gridOrigin.x)}, {formatNumber(result.gridOrigin.y)} px</span>
            <span>Current grid: {formatNumber(props.scene.gridSize)} px</span>
          </>
        ) : <span>{projected ? `Choose two centers on the same ${axis}, at least 2 pixels apart.` : props.points.length === 2 ? "Choose intersections on the same row or column, at least 2 pixels apart." : "Select both intersections to calculate grid size and origin."}</span>}
      </div>
      {error && <p className="creator-error" role="alert">Calibration failed: {error}</p>}
      <div className="button-row wrap">
        {gridType === "square" && !props.points.length && canTraceImage(props.asset)
          ? <FindPrintedGrid key={`${props.scene.id}:${props.asset.id}:${props.scene.width}:${props.scene.height}`}
              scene={props.scene} asset={props.asset} onError={setError}
              onFound={(points, steps) => { setCellsBetween(String(steps)); props.onPointsChange(points); }} />
          : <button className="ghost-button" type="button" disabled={busy || props.points.length === 0}
              onClick={() => { setError(""); props.onPointsChange([]); }}><RotateCcw size={14} /> Clear points</button>}
        <button className="primary-button" type="button" disabled={busy || !result} onClick={() => void apply()}><Check size={14} /> {busy ? "Applying..." : projected ? `Apply ${gridLabels[gridType]}` : "Apply square grid"}</button>
      </div>
    </section>
  );
}
