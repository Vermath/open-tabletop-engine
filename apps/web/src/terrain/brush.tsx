import { createTimestamped, type DifficultTerrainRegion, type Scene, type TerrainSurface, type VisionPoint } from "@open-tabletop/core";
import { Circle, Eraser, PenLine, Square } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useDevicePreference } from "../device-preference.js";
import type { LocalGeometry } from "../map-geometry/use-scene-geometry.js";
import type { sceneEditCommands } from "../scene-edit-commands.js";
import { sketchPath, type DrawingStyle } from "../sketch/stroke.js";
import { SurfaceSwatch } from "./art.js";
import { surfaceLabel, surfaces, terrainAt, terrainOutline } from "./surface.js";
import "./terrain.css";

interface TerrainBrush extends DrawingStyle {
  shape: "ink" | "box" | "ring" | "eraser";
  surface: TerrainSurface;
  target?: Pick<DifficultTerrainRegion, "id" | "updatedAt">;
  redraw?: boolean;
}
const start: TerrainBrush = { shape: "ink", surface: "water", color: surfaces.water[1], label: "", temporary: false, snap: false };
export function terrainPreferences({ color, shape, snap, surface }: TerrainBrush) {
  return { color, shape, snap, surface };
}

export function validTerrainPreferences(value: unknown): value is ReturnType<typeof terrainPreferences> {
  const saved = value as TerrainBrush;
  return !!saved && Object.keys(saved).length === 4 && ["ink", "box", "ring"].includes(saved.shape) &&
    typeof saved.snap === "boolean" && typeof saved.surface === "string" && Object.hasOwn(surfaces, saved.surface) &&
    typeof saved.color === "string" && /^#[a-f\d]{6}$/i.test(saved.color);
}

const shapes = {
  ink: [PenLine, "Outline", "Trace around the edge. The outline closes automatically."],
  box: [Square, "Box", "Drag between opposite corners."],
  ring: [Circle, "Ring", "Drag from the centre out to the edge."],
  eraser: [Eraser, "Erase", "Press a region to preview. Release inside to erase the top region."],
} as const;

interface Options {
  preferenceKey?: string;
  scene?: Scene;
  local?: LocalGeometry;
  userId: string;
  canSave: boolean;
  objects: ReturnType<typeof sceneEditCommands>;
  apply(scene: Scene): void;
  status(note: string): void;
  report(error: unknown): void;
  showSettings(): void;
}

/** Reuse scene revisions, history and per-region endpoints. An explicit
 * redraw applies once and never replaces a concurrent change. */
export function useTerrainBrush({ scene, local, userId, canSave, objects, apply, status, report, showSettings, preferenceKey }: Options) {
  const [saved, setSaved, resetVersion] = useDevicePreference(preferenceKey, terrainPreferences(start), validTerrainPreferences);
  const fresh = { ...start, ...saved };
  const [brush, setBrush] = useState<TerrainBrush>();
  useLayoutEffect(() => {
    if (resetVersion) setBrush((current) => current && !current.target ? start : current);
  }, [resetVersion]);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const active = canSave && scene ? brush : undefined;
  const edit = (changes: Partial<TerrainBrush>) => {
    if (!active) return;
    const next = { ...active, ...changes };
    if (!next.target && next.shape !== "eraser" && ("shape" in changes || "surface" in changes || "color" in changes || "snap" in changes)) {
      setSaved(terrainPreferences(next));
    }
    setBrush(next);
  };
  const select = (target?: DifficultTerrainRegion) => setBrush(target ? {
    ...start, target: { id: target.id, updatedAt: target.updatedAt }, label: target.label,
    color: target.color ?? surfaces.plain[1], surface: target.surface ?? "plain",
  } : fresh);
  const stale = active?.target && !scene?.difficultTerrain?.some((item) =>
    item.id === active.target!.id && item.updatedAt === active.target!.updatedAt);

  async function paint(raw?: VisionPoint[]) {
    if (!scene || !active || working.current) return;
    const latest = objects.currentSceneForMutation(scene);
    const regions = latest.difficultTerrain ?? [];
    const erase = active.shape === "eraser";
    const target = erase && raw?.length ? terrainAt(scene.difficultTerrain, raw.at(-1)!) : active.target;
    if (erase && !target) { status("No terrain at that point."); return; }
    if ((target && !regions.some((item) => item.id === target.id && item.updatedAt === target.updatedAt)) ||
        scene.width !== latest.width || scene.height !== latest.height) {
      showSettings();
      status("This area changed. Select it again to review the latest terrain.");
      return;
    }
    if (target && raw && !erase && !active.redraw) {
      showSettings();
      status("Choose Redraw area before replacing an outline.");
      return;
    }
    const points = !erase && raw ? terrainOutline(sketchPath(scene, raw, active)) : undefined;
    if (!erase && raw && !points) { status("Draw around a larger area."); return; }
    if (!target && !points) return;
    const label = active.label.trim() || surfaceLabel(active.surface);
    const payload = { label, surface: active.surface, color: active.color, ...(points && { points }) };
    working.current = true;
    setBusy(true);
    try {
      if (local) {
        const updated = target ? regions.flatMap((area) => area.id !== target.id ? [area] : erase ? []
          : [{ ...area, ...payload, updatedAt: new Date().toISOString() }])
          : [...regions, createTimestamped("terrain", { ...payload, points: points!, sceneId: scene.id, createdByUserId: userId })];
        local.commit(scene, { difficultTerrain: updated });
      } else {
        const base = "/api/v1/scenes/" + encodeURIComponent(scene.id) + "/difficult-terrain";
        const key = "scene:terrain:";
        if (!target) apply(await objects.postSceneMutation(latest, base, payload, key + "create"));
        else {
          const path = base + "/" + encodeURIComponent(target.id);
          apply(await (erase
            ? objects.deleteSceneChildMutation(latest, path, key + "remove:" + target.id)
            : objects.patchSceneChildMutation(latest, path, payload, key + "edit:" + target.id)));
        }
      }
      if (active.target) setBrush((current) => current === active ? fresh : current);
      status(erase ? "Terrain erased" : label + (target ? " updated" : " painted"));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const panel = active && scene && <fieldset className="terrain-palette" disabled={busy}>
    <legend className="sr-only">Difficult terrain</legend>
    <p>Public ground · Costs twice the movement. Surfaces add no damage.</p>
    {(!!scene.difficultTerrain?.length || active.target) && <select aria-label="Terrain area" value={active.target?.id ?? ""}
      onChange={(e) => select(scene.difficultTerrain?.find((item) => item.id === e.target.value))}>
      <option value="">Paint a new area</option>
      {scene.difficultTerrain?.map((area, i) => <option key={area.id} value={area.id}>{i + 1} · {area.label}</option>)}
    </select>}
    {stale ? <><p role="alert">This area changed. Select it again to see its latest shape.</p>
      <button className="ghost-button" type="button" onClick={() => select()}>New area</button></> : <>
      {!active.target || active.redraw ? <div className="sketch-tools" role="group" aria-label="Terrain shape">
        {(Object.keys(shapes) as TerrainBrush["shape"][]).map((key) => {
          const [Icon, name, help] = shapes[key];
          if (active.target && key === "eraser") return null;
          return <button key={key} type="button" className="ghost-button" title={help} aria-pressed={active.shape === key}
            onClick={() => edit({ shape: key })}><Icon size={15} />{name}</button>;
        })}
      </div> : null}
      {active.shape !== "eraser" && <>
        <div role="group" aria-label="Ground surface" className="sketch-tools">
          {(Object.keys(surfaces) as TerrainSurface[]).map((surface) => {
            const [name, color] = surfaces[surface];
            return <button key={surface} type="button" className="ghost-button" aria-label={name + " surface"} aria-pressed={surface === active.surface}
              onClick={() => edit({ surface, color, label: active.label === surfaceLabel(active.surface) ? "" : active.label })}>
              <SurfaceSwatch surface={surface} />{name}
            </button>;
          })}
        </div>
        <label>Label<input type="text" aria-label="Terrain label" placeholder={surfaceLabel(active.surface)} maxLength={80} value={active.label}
          onChange={(e) => edit({ label: e.target.value })} />
          <input type="color" aria-label="Terrain tint" value={active.color} onChange={(e) => edit({ color: e.target.value })} /></label>
      </>}
      {active.target && !active.redraw ? <div className="button-row">
        <button type="button" className="ghost-button" onClick={() => edit({ redraw: true })}>Redraw area</button>
        <button type="button" className="primary-button" onClick={() => void paint().catch(report)}>Apply style</button>
      </div> : <>
        {scene.gridType !== "gridless" && active.shape !== "eraser" && <label><input type="checkbox" checked={active.snap}
          onChange={(e) => edit({ snap: e.target.checked })} />Snap to grid</label>}
        {active.redraw && <strong role="status">The next stroke replaces this outline.</strong>}
        <p>{shapes[active.shape][2]}</p>
      </>}
    </>}
  </fieldset>;
  return { active, panel, paint, open: () => select(), close: () => setBrush(undefined) };
}
