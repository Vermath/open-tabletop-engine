import {
  clampScenePoint, normalizeAnnotationRadius, sceneGridSize, snapScenePointToGrid,
  type Scene, type SceneAnnotation, type SceneTemplateShape, type VisionPoint,
} from "@open-tabletop/core";

export interface TemplateBrush {
  shape: SceneTemplateShape;
  color: string;
  snap: boolean;
  distance: string;
  ability: string;
  dc: string;
  formula: string;
  damage: string;
}

export const blankTemplate: TemplateBrush = {
  shape: "circle", color: "#f97316", snap: true, distance: "", ability: "dexterity", dc: "", formula: "", damage: "",
};

export const examples = {
  Burst: { ...blankTemplate, distance: "15", dc: "14", formula: "3d6", damage: "fire" },
  Frost: { ...blankTemplate, shape: "cone", distance: "15", color: "#78cbfa", dc: "13", ability: "constitution", formula: "2d6", damage: "cold" },
  Bolt: { ...blankTemplate, shape: "line", distance: "30", color: "#c19bff", dc: "14", formula: "4d6", damage: "lightning" },
} as const satisfies Record<string, TemplateBrush>;

export function hasUnmodeledMixedDamageType(value: string | undefined): boolean {
  return (value ?? "").split(/[/,+]|\band\b/i).filter((part) => part.trim()).length > 1;
}

function mapUnits(scene: Scene) {
  return scene.gridType === "gridless" ? 1 : sceneGridSize(scene) / 5;
}

export function brushFromArea(scene: Scene, area: SceneAnnotation): TemplateBrush {
  return {
    shape: area.templateShape ?? "circle",
    color: area.color,
    snap: !!area.snapToGrid,
    distance: area.radius ? String(Number((area.radius / mapUnits(scene)).toFixed(3))) : "",
    ability: area.templateSaveAbility ?? "none",
    dc: String(area.templateSaveDc ?? ""),
    formula: area.templateDamageFormula ?? "",
    damage: area.templateDamageType ?? "",
  };
}

/** A locked range snaps the origin only. Snapping the far end again would
 * change diagonal reach, so the saved geometry is marked free. */
export function aimArea(scene: Scene, brush: TemplateBrush, raw: VisionPoint[]) {
  const snap = brush.snap && scene.gridType !== "gridless";
  const place = (p: VisionPoint) => snap ? snapScenePointToGrid(scene, p) : clampScenePoint(scene, p);
  const start = place(raw[0]!);
  const pointer = raw.at(-1)!;
  const desired = Number(brush.distance) * mapUnits(scene);
  const fixed = desired > 0 && Number.isFinite(desired);
  let end = place(pointer);
  let radius: number | undefined;
  if (fixed) {
    const dx = pointer.x - raw[0]!.x, dy = pointer.y - raw[0]!.y;
    const length = Math.hypot(dx, dy);
    // A click places a circle. On the right side, point its handle left.
    const ux = length ? dx / length : start.x > scene.width / 2 ? -1 : 1;
    const uy = length ? dy / length : 0;
    const toEdge = (p: number, d: number, max: number) => d === 0 ? Infinity : d < 0 ? -p / d : (max - p) / d;
    const along = Math.min(desired, toEdge(start.x, ux, scene.width), toEdge(start.y, uy, scene.height));
    end = clampScenePoint(scene, { x: start.x + ux * along, y: start.y + uy * along });
    if (brush.shape === "circle") radius = desired;
    else if (!length) end = start;
  }
  const points = [start, end];
  return { points, radius: normalizeAnnotationRadius(radius, scene, points, brush.shape)!, snapToGrid: snap && !fixed };
}

export function templateFields(brush: TemplateBrush) {
  return {
    color: brush.color, templateShape: brush.shape,
    templateSaveAbility: brush.ability === "none" ? undefined : brush.ability,
    templateSaveDc: brush.dc ? Number(brush.dc) : undefined,
    templateDamageFormula: brush.formula.trim() || undefined,
    templateDamageType: brush.damage.trim() || undefined,
  };
}
