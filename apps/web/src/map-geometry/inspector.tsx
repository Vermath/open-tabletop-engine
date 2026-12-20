import { setDoorConcealed, wallBlocksMovement, type LightSource, type Scene, type Wall, type WallKind } from "@open-tabletop/core";
import { ChevronLeft, ChevronRight, DoorOpen, Scissors, Trash2 } from "lucide-react";
import { useState } from "react";
import { titleCaseWallKind } from "../board-layers.js";
import { fitPortal, identify, remove, setBarrierKind, splitBarrier, update, type Change, type Feature, type Geometry, type Selection } from "./edit.js";
import { midpoint } from "./placement.js";
import { WallSightSettings, type SightProbe } from "./wall-sight.js";

interface Props {
  scene: Scene;
  geometry: Geometry;
  feature?: Feature;
  join: boolean;
  canManageDoors?: boolean;
  width: number;
  probe?: SightProbe;
  onProbe(probe?: SightProbe): void;
  onSelect(selection?: Selection): void;
  onChange(change: Change): void;
}

function NumberField({ label, value, min = 0, max, onValue }: {
  label: string; value: number; min?: number; max: number; onValue(value: number): void;
}) {
  const [draft, setDraft] = useState<string>();
  return <label>{label}<input type="number" min={min} max={max} step="any" required
    value={draft ?? Number(value.toFixed(3))} onChange={(event) => setDraft(event.target.value)}
    onKeyDown={(event) => {
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === "Escape") { event.preventDefault(); setDraft(undefined); }
    }}
    onBlur={(event) => {
      if (draft === undefined) return;
      const next = event.currentTarget.valueAsNumber;
      if (Number.isFinite(next)) onValue(Math.min(max, Math.max(min, next)));
      setDraft(undefined);
    }} /></label>;
}

function Check({ label, checked, onCheck, disabled }: { label: string; checked: boolean; onCheck(value: boolean): void; disabled?: boolean }) {
  return <label className="trace-check"><input type="checkbox" checked={checked} disabled={disabled}
    onChange={(event) => onCheck(event.target.checked)} />{label}</label>;
}

function BarrierSettings({ scene, geometry, feature: wall, width, onChange, join, canManageDoors, probe, onProbe }: Props & { feature: Wall }) {
  const kind = wall.kind ?? "wall";
  const patch = (changes: Partial<Wall>) => onChange(update(geometry, { ...wall, ...changes }, join));
  const door = kind === "door";
  return <>
    <label className="trace-detail">Barrier
      <select value={kind} onChange={(event) => onChange(update(geometry, setBarrierKind(wall, event.target.value as WallKind), false))}>
        <option value="wall">Wall</option><option value="terrain">Terrain</option>
        <option value="door">Door</option><option value="window">Window</option>
      </select>
    </label>
    <div className="trace-numbers">
      {(["x1", "y1", "x2", "y2"] as const).map((axis) => <NumberField key={axis} label={(axis.endsWith("1") ? "Start " : "End ") + axis[0]!.toUpperCase()}
        max={axis[0] === "x" ? scene.width : scene.height} value={wall[axis]} onValue={(value) => patch({ [axis]: value })} />)}
    </div>
    {door || kind === "window" ? <div>
      {door && canManageDoors && <Check label="Secret door" checked={!!wall.concealed}
        onCheck={(concealed) => onChange(update(geometry, setDoorConcealed(wall, concealed), false))} />}
      {wall.concealed ? <p>Players see a solid wall. Check it with Sight. On the board, select the crossed eye to reveal the door.</p> :
        <Check label={door ? "Open door" : "Open window"} checked={!!wall.open} disabled={wall.locked} onCheck={(open) => patch({ open })} />}
      {door && <Check label="Lock door" checked={!!wall.locked} onCheck={(locked) => patch({ locked, open: locked ? false : !!wall.open })} />}
      {canManageDoors && <label className="trace-detail">{wall.concealed ? "Once revealed" : "Player access"}
        <select value={wall.playerAccess ?? "gm"} onChange={(event) => patch({ playerAccess: event.target.value as Wall["playerAccess"] })}>
          <option value="gm">GM only</option>
          <option value="ask">Ask GM</option>
          <option value="operate">Nearby players</option>
        </select>
      </label>}
      {wall.concealed ? <p>Revealing keeps the door closed{wall.locked ? " and locked" : ""}.</p> :
        wall.playerAccess === "ask" ? <p>Players in reach can ask you privately. {wall.locked && "Approval unlocks and opens this door."}</p> :
        wall.playerAccess === "operate" && <p>{wall.locked ? "Players see a lock. Only a GM can unlock it." :
          "A player can open or close it with a nearby token in clear sight."}</p>}
    </div> : <div className="trace-actions">
      <button type="button" className="ghost-button" onClick={() => onChange(fitPortal(geometry, wall, midpoint(wall), "door", width))}>
        <DoorOpen size={15} /> Insert door
      </button>
      <button type="button" className="ghost-button" onClick={() => onChange(splitBarrier(geometry, wall, midpoint(wall)))}>
        <Scissors size={15} /> Split wall
      </button>
    </div>}
    {!wall.concealed && <div>
      {(door || kind === "window") && <p>When closed</p>}
      <Check label="Blocks movement" checked={wallBlocksMovement({ ...wall, open: false })} onCheck={(blocksMovement) => patch({ blocksMovement })} />
      <WallSightSettings scene={scene} wall={wall} probe={probe} onProbe={onProbe}
        onChange={(next) => onChange(update(geometry, next, false))} />
    </div>}
  </>;
}

function LightSettings({ scene, geometry, feature: light, onChange }: Props & { feature: LightSource }) {
  const dark = light.kind === "darkness";
  const patch = (changes: Partial<LightSource>) => onChange(update(geometry, { ...light, ...changes }, false));
  const radius = light.dimRadius ?? light.radius;
  return <>
    <div className="trace-numbers">
      <NumberField label="Light X" max={scene.width} value={light.x} onValue={(x) => patch({ x })} />
      <NumberField label="Light Y" max={scene.height} value={light.y} onValue={(y) => patch({ y })} />
      <NumberField label="Total radius" min={1} max={10000} value={radius} onValue={(size) => patch({
        radius: size, dimRadius: size, brightRadius: light.brightRadius && Math.min(light.brightRadius, size * .99),
      })} />
      {!dark && <NumberField label="Bright radius" min={0} max={radius * .99} value={light.brightRadius ?? 0}
        onValue={(brightRadius) => patch({ brightRadius: brightRadius || undefined })} />}
      <NumberField label="Intensity %" min={0} max={100} value={(light.intensity ?? .28) * 100} onValue={(percent) => patch({ intensity: percent / 100 })} />
      <label>Colour<input type="color" value={light.color} onChange={(event) => patch({ color: event.target.value })} /></label>
    </div>
    {dark ? <Check label="Magical darkness" checked={!!light.magical} onCheck={(magical) => patch({ magical })} />
      : <label className="trace-detail">Glow<select value={light.animation ?? "none"}
        onChange={(event) => patch({ animation: event.target.value as LightSource["animation"] })}>
        <option value="none">Steady</option><option value="flicker">Flicker</option><option value="pulse">Pulse</option>
      </select></label>}
    <Check label="Walls cast shadows" checked={light.shadows !== false} onCheck={(shadows) => patch({ shadows })} />
  </>;
}

export function GeometryInspector(props: Props) {
  const { geometry, feature, onChange, onSelect } = props;
  const features: Feature[] = [...geometry.walls, ...geometry.lights];
  const index = feature ? features.indexOf(feature) : -1;
  const step = (n: number) => onSelect(identify(features[(n + features.length) % features.length]!));
  if (!features.length) return <p>Start with Room for a rectangle or Wall to trace a connected outline. Put a door on a wall to cut an opening.</p>;
  return <div className="trace-focus">
    <div className="trace-switcher">
      <button type="button" className="icon-button" aria-label="Previous feature" onClick={() => step(Math.max(0, index) - 1)}><ChevronLeft size={16} /></button>
      <select aria-label="Selected feature" value={index} onChange={(event) => step(Number(event.target.value))}>
        <option value="-1" disabled>Select a feature</option>
        {features.map((item, i) => <option value={i} key={i}>
          {"x1" in item ? (item.concealed ? "Secret door" : titleCaseWallKind(item.kind)) + " " + (i + 1)
            : (item.kind === "darkness" ? "Darkness " : "Light ") + (i + 1 - geometry.walls.length)}
        </option>)}
      </select>
      <button type="button" className="icon-button" aria-label="Next feature" onClick={() => step(index + 1)}><ChevronRight size={16} /></button>
    </div>
    {feature ? <>
      {"x1" in feature ? <BarrierSettings key={feature.id} {...props} feature={feature} /> : <LightSettings key={feature.id} {...props} feature={feature} />}
      <button type="button" className="ghost-button" onClick={() => onChange(remove(geometry, feature))}>
        <Trash2 size={15} /> Remove feature
      </button>
    </> : <p>Select an existing feature to move or adjust it. Moving a shared corner can reshape several walls at once.</p>}
  </div>;
}
