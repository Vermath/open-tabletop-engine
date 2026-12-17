import {
  isGridType, sceneGridTypes, UNIVERSAL_VTT_LIMITS,
  type UniversalVttImportOptions, type UniversalVttLayout, type UniversalVttPlan
} from "@open-tabletop/core";
import { RotateCcw } from "lucide-react";
import { useMemo, type RefObject } from "react";
import { gridLabels } from "./scene-grid-fields.js";
import { formatNumber } from "./sheet-format.js";

interface SettingsProps {
  name: string;
  nameRef: RefObject<HTMLInputElement | null>;
  onName(value: string): void;
  disabled: boolean;
  plan: UniversalVttPlan;
  layout?: UniversalVttLayout;
  options: UniversalVttImportOptions;
  onChange(value: UniversalVttImportOptions): void;
}

const rotations = [0, 90, 180, 270] as const;

export function UniversalVttSettings({ name, nameRef, onName, disabled, plan, layout, options, onChange }: SettingsProps) {
  const portalCount = useMemo(() => plan.walls.filter((wall) => wall.kind === "door").length, [plan]);
  const wallCount = plan.walls.length - portalCount;
  const gridType = layout?.settings.gridType ?? options.gridType ?? plan.gridType ?? "square";
  const dynamic = options.visibilityMode !== "fog";
  const update = (value: UniversalVttImportOptions) => onChange({ ...options, ...value });
  return <fieldset className="universal-vtt-settings" disabled={disabled}>
    <legend className="sr-only">Import settings</legend>
    <label>
      <span>Scene name</span>
      <input ref={nameRef} aria-label="Imported scene name" value={name} maxLength={160} required
        onChange={(event) => onName(event.target.value)} aria-invalid={!name.trim()} />
    </label>
    <div className="universal-vtt-section">
      <strong>Map &amp; grid</strong>
      <button type="button" className="ghost-button" onClick={() => onChange({})}><RotateCcw size={13} aria-hidden="true" /> Reset settings</button>
    </div>
    <div className="universal-vtt-fields">
      <label>
        <span>Rotate clockwise</span>
        <select value={options.rotation ?? 0} onChange={(event) => update({ rotation: rotations.find((v) => v === Number(event.target.value)) })}>
          {rotations.map((angle) => <option key={angle} value={angle}>{angle}°</option>)}
        </select>
      </label>
      <label>
        <span>Pixels per cell</span>
        <input type="number" inputMode="numeric" min={1} max={UNIVERSAL_VTT_LIMITS.gridSize} step={1} aria-invalid={!layout}
          value={(options.gridSize ?? plan.gridSize) || ""} onChange={(event) => update({ gridSize: Number(event.target.value) })} />
      </label>
      <label>
        <span>Grid type</span>
        <select value={options.gridType ?? ""} onChange={(event) => update({ gridType: isGridType(event.target.value) ? event.target.value : undefined })}>
          <option value="">Auto{!options.gridType && ` · ${gridLabels[gridType]}`}</option>
          {sceneGridTypes.map((kind) => <option key={kind} value={kind}>{gridLabels[kind]}</option>)}
        </select>
      </label>
      <label className="universal-vtt-check">
        <input type="checkbox" disabled={gridType === "gridless"} checked={gridType !== "gridless" && options.showGrid !== false}
          onChange={(event) => update({ showGrid: event.target.checked })} />
        <span>Show grid</span>
      </label>
    </div>
    <p>Changing cell size scales the artwork and all layers together.</p>
    <strong>Layers &amp; vision</strong>
    <div className="universal-vtt-fields">
      <label className="universal-vtt-check">
        <input type="checkbox" disabled={!wallCount} checked={wallCount > 0 && options.includeWalls !== false}
          onChange={(event) => update({ includeWalls: event.target.checked })} />
        <span>Walls ({formatNumber(wallCount)})</span>
      </label>
      <label className="universal-vtt-check">
        <input type="checkbox" disabled={!plan.lights.length} checked={plan.lights.length > 0 && options.includeLights !== false}
          onChange={(event) => update({ includeLights: event.target.checked })} />
        <span>Lights ({formatNumber(plan.lights.length)})</span>
      </label>
    </div>
    {portalCount > 0 && <label>
      <span>Portals ({formatNumber(portalCount)})</span>
      <select value={options.portals ?? "doors"} onChange={(event) => update({ portals: event.target.value as UniversalVttImportOptions["portals"] })}>
        <option value="doors">Keep open and closed doors</option>
        <option value="open_as_windows">Turn open doors into windows</option>
        <option value="omit">Skip doors and windows</option>
      </select>
    </label>}
    {options.portals === "open_as_windows" && <p>Windows allow sight and block movement. Closed doors stay closed.</p>}
    <label>
      <span>Player visibility</span>
      <select value={dynamic ? "dynamic" : "fog"} onChange={(event) => update({ visibilityMode: event.target.value === "fog" ? "fog" : "dynamic" })}>
        <option value="dynamic">Dynamic lighting</option>
        <option value="fog">Authored fog</option>
      </select>
    </label>
    <p>{dynamic
      ? "Before activation, give each player a token with vision and add light or darkvision."
      : "Players see the whole map on activation. Hide secret areas with fog first."}</p>
  </fieldset>;
}
