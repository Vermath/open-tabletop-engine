import type { Scene, SceneAnnotationKind, SceneAnnotationLayer } from "@open-tabletop/core";
import { useLayoutEffect, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { devicePreferenceKey, useDevicePreference } from "./device-preference.js";
import type { DrawingStyle } from "./sketch/stroke.js";
import { seatStorageScope } from "./table-seat.js";
import { blankTemplate, type TemplateBrush } from "./templates/aim.js";

export const annotationLayers: SceneAnnotationLayer[] = ["measurement", "effects", "drawings", "notes"];
type LayerVisibility = Record<SceneAnnotationLayer, boolean>;
type Layers = Partial<Record<SceneAnnotationKind, SceneAnnotationLayer>>;
type Style = Pick<DrawingStyle, "shape" | "color" | "snap">;
type Preferences = {
  ink: Style;
  area: Pick<TemplateBrush, "shape" | "color" | "snap">;
  visibility: "gm" | "public";
  layers: Layers;
};

export function mapPreferenceKey(kind: string, seat?: CampaignMemberInfo, ...scope: string[]) {
  if (seat?.active && seat.userId === seat.user.id && seatStorageScope(seat).every(Boolean)) {
    return devicePreferenceKey(kind, ...seatStorageScope(seat), ...scope);
  }
}

export function validLayerVisibility(value: unknown): value is LayerVisibility {
  const data = value as LayerVisibility;
  return !!data && Object.keys(data).length === 4 && annotationLayers.every((key) => typeof data[key] === "boolean");
}

function areaStyle({ shape, color, snap }: TemplateBrush): Preferences["area"] {
  return { shape, color, snap };
}

export function reusableInk(current: Style, next: DrawingStyle): Style {
  const { shape, color, snap } = next;
  return { color, snap, shape: shape === "label" || shape === "eraser" ? current.shape : shape };
}

function validStyle(item: Style | Preferences["area"], choices: string[]) {
  return !!item && Object.keys(item).length === 3 && choices.includes(item.shape) &&
    typeof item.snap === "boolean" && typeof item.color === "string" && /^#[a-f\d]{6}$/i.test(item.color);
}

export function validMapTools(value: unknown): value is Preferences {
  const data = value as Preferences;
  return !!data && Object.keys(data).length === 4 &&
    validStyle(data.ink, ["ink", "arrow", "route", "box", "ring"]) &&
    validStyle(data.area, ["circle", "cone", "line"]) &&
    (data.visibility === "public" || data.visibility === "gm") && !!data.layers && typeof data.layers === "object" &&
    !Array.isArray(data.layers) && Object.entries(data.layers).every(([key, layer]) =>
      (key === "drawing" || key === "template") && annotationLayers.includes(layer));
}

const unchanged = (a: Style | Preferences["area"], b: Style | Preferences["area"]) =>
  a.shape === b.shape && a.color === b.color && a.snap === b.snap;

/** Persist only the drawing instruments. Pending text, rolls, party sends,
 * erase gestures and template targets end with their editing session. */
export function useMapToolPreferences(seat: CampaignMemberInfo | undefined, scene: Scene | undefined, canSave: boolean, canSketch: boolean) {
  const key = mapPreferenceKey("map-tools", seat, canSave ? "edit" : "play");
  const [settings, set] = useDevicePreference<Preferences>(key, {
    ink: { shape: canSave ? "ink" : "arrow", color: blankTemplate.color, snap: false },
    area: areaStyle(blankTemplate), visibility: "public", layers: {}
  }, validMapTools);
  const [visibleAnnotationLayers, setVisibleAnnotationLayers] = useDevicePreference<LayerVisibility>(
    scene && mapPreferenceKey("annotation-layers", seat, scene.id, scene.createdAt),
    { measurement: true, effects: true, drawings: true, notes: true }, validLayerVisibility);
  const [drawingStyle, changeInk] = useState<DrawingStyle>(() => ({ ...settings.ink, temporary: false, label: "" }));
  const [templateBrush, changeTemplate] = useState<TemplateBrush>(() => ({ ...blankTemplate, ...settings.area }));
  useLayoutEffect(() => {
    changeInk({ ...settings.ink, temporary: false, label: "" });
    changeTemplate({ ...blankTemplate, ...settings.area });
  }, [key, scene?.id, canSave, canSketch]);

  function changeBrush(patch: Partial<DrawingStyle>) {
    const next = { ...drawingStyle, ...patch };
    changeInk(next);
    const ink = reusableInk(settings.ink, next);
    if (!unchanged(ink, settings.ink)) set((current) => ({ ...current, ink }));
  }

  function setTemplateBrush(next: TemplateBrush) {
    changeTemplate(next);
    if (!unchanged(next, settings.area)) set((current) => ({ ...current, area: areaStyle(next) }));
  }

  return {
    drawingStyle, changeBrush, templateBrush, setTemplateBrush, visibleAnnotationLayers, setVisibleAnnotationLayers,
    annotationVisibility: settings.visibility, setAnnotationVisibility: (visibility: Preferences["visibility"]) => set((current) => ({ ...current, visibility })),
    layers: settings.layers, setLayers: (layers: Layers) => set((current) => ({ ...current, layers })),
  };
}
