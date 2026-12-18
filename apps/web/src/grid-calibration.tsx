import { isProjectedGrid, sceneGridTypes, type MapAsset, type Scene } from "@open-tabletop/core";
import { Check, ChevronDown, ChevronUp, Grid2X2, RotateCcw, X } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  alignmentSource, changeMeasure, createGridAlignment, editCoordinate, gridRecommendation,
  type GridAlignment, type GridApproval, type Measure,
} from "./grid-alignment.js";
import { canTraceImage } from "./map-trace/frame.js";
import { FindPrintedGrid } from "./map-trace/find-grid.js";
import { useMovablePanel } from "./movable-panel.js";
import { gridLabels } from "./scene-grid-fields.js";
import { formatNumber } from "./sheet-format.js";
import "./grid-alignment.css";

export { gridCalibrationResult } from "./grid-alignment.js";

export function useGridAlignment(scene?: Scene) {
  // An unrelated token update must not reset the GM's measurement.
  const source = scene && alignmentSource(scene);
  return useMemo(() => scene && createGridAlignment(scene), [source]);
}

const methods = [
  ["line", "Span", "Two intersections or cell centers on the same axis"],
  ["block", "Block", "Opposite corners of a square of cells"],
  ["size", "Spacing", "Enter a known cell size and place a single anchor"],
] as const;

export function GridCalibrationPanel({ scene, asset, alignment, onApply, onClose }: {
  scene: Scene;
  asset?: MapAsset;
  alignment: GridAlignment;
  onApply(result: GridApproval): Promise<void>;
  onClose(): void;
}) {
  const panel = useMovablePanel({ x: 12, y: 12 });
  const draft = useSyncExternalStore(alignment.subscribe, alignment.snapshot, alignment.snapshot);
  const { gridType, measure, points, cells, size, overlay, preview } = draft;
  const result = gridRecommendation(draft);
  const projected = isProjectedGrid(gridType);
  const axis = gridType === "hex-flat" ? "column" : "row";
  const known = measure === "size";
  const block = measure === "block";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function select(next: Measure, shape = gridType) {
    setError("");
    alignment.edit(changeMeasure(scene, draft, next, shape));
  }

  async function apply() {
    if (!result || busy) return;
    setBusy(true);
    setError("");
    try {
      await onApply({ ...result, gridType, overlay, source: alignment.source });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  const guide = known
    ? `Enter the cell size. Tap a ${projected ? "cell center" : "grid intersection"} to anchor it.`
    : block
      ? `Drag across a ${cells || "3"} × ${cells || "3"} block, or tap opposite corners. Measure square cells only.`
      : projected
        ? `Pick two centers on the same ${axis}. Count steps along that ${axis}, skipping staggered cells.`
        : "Tap two intersections on the same row or column, or drag from one to the other. Count the cells between them.";
  const pointName = projected ? "center" : block ? "corner" : "intersection";
  const Collapse = panel.collapsed ? ChevronDown : ChevronUp;
  return <section className="grid-calibration-panel movable-panel" aria-labelledby="grid-calibration-title"
    style={panel.style} {...panel.panelProps}>
    <header className="floating-panel-header" title="Drag to move the panel" {...panel.dragHandleProps}>
      <Grid2X2 size={17} aria-hidden="true" />
      <h2 id="grid-calibration-title">{panel.collapsed ? result ? formatNumber(result.gridSize) + " px" : "Align grid" : "Match the map grid"}</h2>
      <button className="icon-button" type="button" aria-expanded={!panel.collapsed}
        aria-label={panel.collapsed ? "Expand grid calibration" : "Minimize grid calibration"}
        onClick={() => panel.setCollapsed(!panel.collapsed)}><Collapse size={16} /></button>
      <button className="icon-button" type="button" aria-label="Close grid calibration" disabled={busy} onClick={onClose}><X size={16} /></button>
    </header>
    <div className="grid-calibration-fields" inert={busy}>
      <label className="calibration-row">
        <span>Grid shape</span>
        <select aria-label="Calibration grid shape" value={gridType} onChange={(event) => {
          const shape = sceneGridTypes.find((type) => type === event.target.value);
          if (shape && shape !== "gridless") select(block ? "line" : measure, shape);
        }}>
          {sceneGridTypes.filter((kind) => kind !== "gridless").map((kind) => <option key={kind} value={kind}>{gridLabels[kind]}</option>)}
        </select>
      </label>
      <div className="calibration-method" role="group" aria-label="Measure grid">
        {methods.map(([id, label, title]) => (id !== "block" || !projected) &&
          <button type="button" className="ghost-button" key={id} aria-pressed={measure === id}
            title={title} onClick={() => { if (id !== measure) select(id); }}>{label}</button>)}
      </div>
      {!projected && !known && !points.length && canTraceImage(asset) &&
        <FindPrintedGrid scene={scene} asset={asset} onError={setError}
          onFound={(found, steps) => alignment.edit({ points: found, cells: String(steps), measure: "line", preview: true })} />}
      <p>{guide}</p>
      <label className="calibration-row grid-calibration-cell-count">
        <span>{known ? "Cell size (px)" : projected ? "Steps between centers" : block ? "Cells per side" : "Cells between lines"}</span>
        {known ? <input aria-label="Calibration cell size" type="number" min={1} max={10_000} step={.1} value={size}
          onChange={(event) => alignment.edit({ size: event.target.value })} />
          : <input aria-label="Grid cells between calibration points" type="number" min={1} step={1} value={cells}
            onChange={(event) => alignment.edit({ cells: event.target.value })} />}
      </label>
      <div className="grid-calibration-coordinates">
        {(known ? [0] : [0, 1]).map((index) => {
          const prefix = index ? "Second" : "First";
          return <fieldset key={index}>
            <legend>{prefix} {pointName}</legend>
            {(["x", "y"] as const).map((dim) => <label key={dim}><span>{dim.toUpperCase()}</span>
              <input type="number" step="any" aria-label={prefix + " calibration point " + dim.toUpperCase()}
                value={Number.isFinite(points[index]?.[dim]) ? points[index]![dim] : ""}
                onChange={(event) => alignment.edit({ points: editCoordinate(draft, index, dim, event.target.valueAsNumber) })} />
            </label>)}
          </fieldset>;
        })}
      </div>
      <div className="grid-calibration-review" role="status" aria-live="polite">
        {result ? <>
          <strong>Recommended grid: {formatNumber(result.gridSize)} px</strong>
          <span>Grid origin: {formatNumber(result.gridOrigin.x)}, {formatNumber(result.gridOrigin.y)} px</span>
          <span>Current grid: {formatNumber(scene.gridSize)} px</span>
        </> : <span>{known ? "Choose a valid size and anchor." : points.length < 2 ? "Pick both points to preview the grid."
          : block ? "Measure equal sides of a square and check the cell count."
            : `Choose two points on the same ${projected ? axis : "row or column"} and a whole number of cells.`}</span>}
      </div>
      {result && <p>Drag a marker to refine. Arrow keys move 1 px, Shift moves 0.1 px.</p>}
      <label className="inline-check"><input type="checkbox" checked={preview}
        onChange={(event) => alignment.edit({ preview: event.target.checked })} /> Preview grid on map</label>
      <label className="inline-check"><input type="checkbox" checked={overlay}
        onChange={(event) => alignment.edit({ overlay: event.target.checked })} /> Show grid during play</label>
      {!overlay && <p>Snapping stays on. Use the grid printed on the map.</p>}
      {gridType !== scene.gridType && <p>Changing grid shape affects movement and measurements. Existing pieces stay in place.</p>}
      {error && <p className="creator-error" role="alert">{error}</p>}
      <div className="button-row wrap">
        <button className="ghost-button" type="button" disabled={busy || !points.length}
          onClick={() => { setError(""); alignment.edit({ points: [] }); }}><RotateCcw size={14} /> Clear points</button>
        <button className="primary-button" type="button" disabled={busy || !result} onClick={() => void apply()}>
          <Check size={14} /> {busy ? "Applying…" : projected ? `Apply ${gridLabels[gridType]}` : "Apply square grid"}
        </button>
      </div>
    </div>
  </section>;
}
