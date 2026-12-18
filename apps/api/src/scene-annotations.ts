import {
  annotationTranslationDelta, clampScenePoint, createTimestamped, normalizeAnnotationRadius, planAnnotationGroupEdit,
  snapScenePointToGrid, templateTargets, translatedAnnotationPoints,
  type Scene, type SceneAnnotation, type SceneAnnotationGroupRequest, type SceneAnnotationKind, type SceneAnnotationLayer, type SceneTemplateShape, type VisionPoint,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import { canCampaign, canReadSceneRecord, canScenePermission } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export type SceneAnnotationChange = Partial<Pick<SceneAnnotation,
  "label" | "visibility" | "color" | "groupId" | "groupLabel" | "sortOrder" | "snapToGrid" | "points" | "radius" |
  "templateSaveAbility" | "templateSaveDc" | "templateDamageFormula" | "templateDamageType"
>> & { layer?: string; expiresInSeconds?: number };

export type SceneAnnotationInput = SceneAnnotationChange & { kind?: SceneAnnotationKind; templateShape?: string };

const annotationLimit = 100;

export function canEditAnnotationGroup(store: StateStore, userId: string, scene: Scene) {
  return !!activeCampaignSeat(store.state, scene.campaignId, userId) && canReadSceneRecord(store, userId, scene) &&
    canScenePermission(store, userId, scene, "scene.update");
}

function validGroupCommand(body: unknown): body is SceneAnnotationGroupRequest {
  if (!isRecord(body) || typeof body.expectedUpdatedAt !== "string" || !Array.isArray(body.annotationIds)) return false;
  const ids = body.annotationIds;
  if (!ids.length || ids.length > annotationLimit || ids.some((id) => typeof id !== "string" || !id.length) ||
      new Set(ids).size !== ids.length) return false;
  const size = Object.keys(body).length;
  if (body.action === "delete") return size === 3;
  if (size !== 4) return false;
  if (body.action === "recolor") return typeof body.color === "string" && /^#[a-f0-9]{6}$/i.test(body.color);
  return body.action === "move" && isRecord(body.delta) && Object.keys(body.delta).length === 2 &&
    Number.isFinite(body.delta.x) && Number.isFinite(body.delta.y);
}

/** Check the complete request before capturing undo or touching storage. */
export function prepareAnnotationGroup(store: StateStore, userId: string, scene: Scene, body: unknown) {
  if (!validGroupCommand(body)) return { error: "invalid" } as const;
  const updatedAt = nextRevisionTimestamp(scene.updatedAt);
  const plan = planAnnotationGroupEdit(scene, body, canCampaign(store, userId, scene.campaignId, "token.reveal"), updatedAt);
  if (plan.error) return { error: plan.error };
  if (body.action === "move") for (const mark of plan.edited) refreshTemplateTargets(store, scene, mark);
  return { ...plan, updatedAt, action: body.action };
}

/** A player ping must never evict an authored drawing or template. Check
 * capacity before recording undo history, and keep the prior array intact. */
export function annotationsWithNewMark(scene: Scene, mark: SceneAnnotation): SceneAnnotation[] | undefined {
  const now = Date.now();
  const current = Array.isArray(scene.annotations) ? scene.annotations : [];
  const next = current.filter((item) => {
    const expiry = item.expiresAt ? Date.parse(item.expiresAt) : NaN;
    return !Number.isFinite(expiry) || expiry > now;
  });
  if (next.length === annotationLimit) {
    const ping = next.findIndex((item) => item.kind === "ping");
    if (ping >= 0) next.splice(ping, 1);
  }
  return next.length < annotationLimit ? [...next, mark] : undefined;
}

export function ensureSceneAnnotations(scene: Scene): SceneAnnotation[] {
  if (!Array.isArray(scene.annotations)) scene.annotations = [];
  return scene.annotations;
}

function annotationDetails(annotation: SceneAnnotation) {
  const { kind, layer, groupId, groupLabel, templateShape, templateSaveAbility, templateSaveDc,
    templateDamageFormula, templateDamageType, affectedTokenIds, rulesSystemId } = annotation;
  return { kind, layer, groupId, groupLabel, templateShape, templateSaveAbility, templateSaveDc,
    templateDamageFormula, templateDamageType, affectedTokenIds, rulesSystemId };
}

export function appendSceneAnnotationHistory(scene: Scene, actorUserId: string, action: "create" | "update" | "delete", annotation: SceneAnnotation) {
  if (!Array.isArray(scene.annotationHistory)) scene.annotationHistory = [];
  const history = scene.annotationHistory;
  history.push(createTimestamped("annoh", {
    sceneId: scene.id, annotationId: annotation.id, visibility: annotation.visibility ?? "public", action,
    ...annotationDetails(annotation), actorUserId,
  }));
  if (history.length > annotationLimit) history.splice(0, history.length - annotationLimit);
}

export function normalizeSceneAnnotationKind(kind: unknown): SceneAnnotationKind | undefined {
  if (kind === "ping" || kind === "ruler" || kind === "template" || kind === "drawing") return kind;
  return undefined;
}

function normalizeSceneAnnotationLayer(layer: unknown, kind: SceneAnnotationKind): SceneAnnotationLayer {
  if (layer === "measurement" || layer === "effects" || layer === "drawings" || layer === "notes") return layer;
  if (kind === "template") return "effects";
  if (kind === "drawing") return "drawings";
  return "measurement";
}

function normalizeAnnotationGroupLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().replace(/\s+/g, " ").slice(0, 48);
  return normalized || undefined;
}

function normalizeAnnotationGroupId(groupId: unknown, groupLabel: string | undefined): string | undefined {
  if (typeof groupId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(groupId.trim())) return groupId.trim();
  if (!groupLabel) return undefined;
  return (
    groupLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || undefined
  );
}

function normalizeSceneTemplateShape(value: unknown): SceneTemplateShape {
  if (value === "line" || value === "cone") return value;
  return "circle";
}

function normalizeTemplateSaveAbility(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized || normalized === "none") return undefined;
  return normalized.slice(0, 24);
}

function normalizeTemplateSaveDc(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(40, Math.max(1, Math.round(value)));
}

function normalizeTemplateDamageFormula(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().replace(/\s+/g, " ").slice(0, 48);
  if (!normalized) return undefined;
  return /^[0-9dD+\-*/ ()]+$/.test(normalized) ? normalized : undefined;
}

function normalizeTemplateDamageType(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    // Preserve separators so mixed damage still requires a manual ruling.
    .replace(/[^a-z ,/+-]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 24);
  return normalized || undefined;
}

function validateAnnotationFields(body: SceneAnnotationChange) {
  if (body.visibility !== undefined && body.visibility !== "public" && body.visibility !== "gm") return { error: "Annotation visibility must be public or gm" };
  if (body.label !== undefined && typeof body.label !== "string") return { error: "Annotation label must be text" };
}

function annotationPoints(scene: Scene, kind: SceneAnnotationKind, raw: VisionPoint[], snap: boolean, original?: VisionPoint[]):
  { points: VisionPoint[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "Annotation points must be an array" };
  const points = raw.filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y));
  const min = kind === "ping" ? 1 : 2;
  if (points.length < min) return { error: `${kind} annotation requires at least ${min} valid point${min === 1 ? "" : "s"}` };
  // Snap one translation before normalization can distort the geometry at a boundary.
  const delta = original && annotationTranslationDelta(original, raw);
  if (original && delta) return { points: translatedAnnotationPoints(scene, original, delta, snap) };
  const max = kind === "drawing" ? 80 : kind === "template" ? 16 : 2;
  const place = snap ? snapScenePointToGrid : clampScenePoint;
  return { points: points.slice(0, max).map((point) => place(scene, point)) };
}

export function normalizeSceneAnnotationInput(scene: Scene, userId: string, body: SceneAnnotationInput, kind: SceneAnnotationKind): { annotation: SceneAnnotation } | { error: string } {
  const error = validateAnnotationFields(body);
  if (error) return error;
  const snapToGrid = scene.gridType !== "gridless" && body.snapToGrid === true;
  const normalized = annotationPoints(scene, kind, body.points ?? [], snapToGrid);
  if ("error" in normalized) return normalized;
  const normalizedPoints = normalized.points;
  const templateShape = kind === "template" ? normalizeSceneTemplateShape(body.templateShape) : undefined;
  const radius = kind === "template" ? normalizeAnnotationRadius(body.radius, scene, normalizedPoints, templateShape) : undefined;
  if (kind === "template" && radius === undefined) return { error: "template annotation requires a non-negative radius" };
  const layer = normalizeSceneAnnotationLayer(body.layer, kind);
  const groupLabel = normalizeAnnotationGroupLabel(body.groupLabel);
  const groupId = normalizeAnnotationGroupId(body.groupId, groupLabel);
  const templateSaveAbility = kind === "template" ? normalizeTemplateSaveAbility(body.templateSaveAbility) : undefined;
  const templateSaveDc = kind === "template" ? normalizeTemplateSaveDc(body.templateSaveDc) : undefined;
  const templateDamageFormula = kind === "template" ? normalizeTemplateDamageFormula(body.templateDamageFormula) : undefined;
  const templateDamageType = kind === "template" ? normalizeTemplateDamageType(body.templateDamageType) : undefined;
  const annotation = createTimestamped("anno", {
    sceneId: scene.id, kind, createdByUserId: userId, visibility: body.visibility ?? "public",
    label: body.label?.trim().slice(0, 80) || undefined, layer, groupId, groupLabel,
    sortOrder: typeof body.sortOrder === "number" && Number.isFinite(body.sortOrder) ? Math.round(body.sortOrder) : undefined,
    templateShape, templateSaveAbility, templateSaveDc, templateDamageFormula, templateDamageType, snapToGrid,
    color: normalizeAnnotationColor(body.color), points: normalizedPoints, radius, expiresAt: normalizeAnnotationExpiry(body.expiresInSeconds),
  }) satisfies SceneAnnotation;
  return { annotation };
}

export function normalizeSceneAnnotationPatch(scene: Scene, annotation: SceneAnnotation, body: SceneAnnotationChange): { patch: Partial<SceneAnnotation> } | { error: string } {
  const error = validateAnnotationFields(body);
  if (error) return error;
  const patch: Partial<SceneAnnotation> = {};
  if (body.visibility !== undefined) patch.visibility = body.visibility;
  if (body.label !== undefined) patch.label = body.label.trim().slice(0, 80) || undefined;
  if (body.color !== undefined) patch.color = normalizeAnnotationColor(body.color);
  if (body.layer !== undefined) patch.layer = normalizeSceneAnnotationLayer(body.layer, annotation.kind);
  if (body.groupLabel !== undefined || body.groupId !== undefined) {
    const groupLabel = normalizeAnnotationGroupLabel(body.groupLabel);
    patch.groupLabel = groupLabel;
    patch.groupId = normalizeAnnotationGroupId(body.groupId, groupLabel);
  }
  if (body.sortOrder !== undefined) {
    if (!Number.isFinite(body.sortOrder)) return { error: "Annotation sortOrder must be a finite number" };
    patch.sortOrder = Math.round(body.sortOrder);
  }
  if (body.snapToGrid !== undefined) patch.snapToGrid = scene.gridType !== "gridless" && body.snapToGrid === true;
  if (body.points !== undefined) {
    const snap = scene.gridType !== "gridless" && (patch.snapToGrid ?? annotation.snapToGrid ?? false);
    const normalized = annotationPoints(scene, annotation.kind, body.points, snap, annotation.points);
    if ("error" in normalized) return normalized;
    patch.points = normalized.points;
  }
  if (annotation.kind === "template") {
    if (body.radius !== undefined) {
      const points = patch.points ?? annotation.points;
      const radius = normalizeAnnotationRadius(body.radius, scene, points, annotation.templateShape);
      if (radius === undefined) return { error: "template annotation requires a non-negative radius" };
      patch.radius = radius;
    }
    if (body.templateSaveAbility !== undefined) patch.templateSaveAbility = normalizeTemplateSaveAbility(body.templateSaveAbility);
    if (body.templateSaveDc !== undefined) patch.templateSaveDc = normalizeTemplateSaveDc(body.templateSaveDc);
    if (body.templateDamageFormula !== undefined) patch.templateDamageFormula = normalizeTemplateDamageFormula(body.templateDamageFormula);
    if (body.templateDamageType !== undefined) patch.templateDamageType = normalizeTemplateDamageType(body.templateDamageType);
  }
  if (body.expiresInSeconds !== undefined) patch.expiresAt = normalizeAnnotationExpiry(body.expiresInSeconds);
  if (Object.keys(patch).length === 0) return { error: "Annotation update must include at least one field" };
  return { patch };
}

export function refreshTemplateTargets(store: StateStore, scene: Scene, annotation: SceneAnnotation) {
  if (annotation.kind !== "template") return;
  annotation.rulesSystemId = store.state.campaigns.find((item) => item.id === scene.campaignId)?.defaultSystemId;
  annotation.affectedTokenIds = templateTargets(scene, annotation, store.state.tokens).map((token) => token.id);
  annotation.effectHint = templateEffectHint(annotation);
}

/** Keep the visible count in step with the stored list, including removals,
 * travel, undo and the projection for a seat with restricted sight. */
export function annotationWithTargets(mark: SceneAnnotation, affectedTokenIds: string[] | undefined): SceneAnnotation {
  const next = { ...mark, affectedTokenIds };
  if (next.kind === "template") next.effectHint = templateEffectHint(next);
  return next;
}

function templateEffectHint(annotation: SceneAnnotation): string | undefined {
  if (annotation.kind !== "template") return undefined;
  const shape = titleCaseAnnotationShape(normalizeSceneTemplateShape(annotation.templateShape));
  const resolution = templateResolutionHint(annotation);
  if (annotation.rulesSystemId === DND_5E_SRD_SYSTEM_ID) return `${shape} template: ${annotation.affectedTokenIds?.length ?? 0} affected token${annotation.affectedTokenIds?.length === 1 ? "" : "s"}${resolution}; apply the spell or feature save, damage, or condition from the D&D action before consuming resources.`;
  return `${shape} template: ${annotation.affectedTokenIds?.length ?? 0} affected token${annotation.affectedTokenIds?.length === 1 ? "" : "s"}${resolution} in this area template.`;
}

function titleCaseAnnotationShape(shape: SceneTemplateShape): string {
  return shape.charAt(0).toUpperCase() + shape.slice(1);
}

function templateResolutionHint(annotation: SceneAnnotation): string {
  const parts: string[] = [];
  const ability = normalizeTemplateSaveAbility(annotation.templateSaveAbility);
  const dc = normalizeTemplateSaveDc(annotation.templateSaveDc);
  const formula = normalizeTemplateDamageFormula(annotation.templateDamageFormula);
  const damage = normalizeTemplateDamageType(annotation.templateDamageType);
  if (dc) parts.push(ability ? `${titleCaseAnnotationLabel(ability)} save DC ${dc}` : `Save DC ${dc}`);
  if (formula) parts.push(`damage ${formula}${damage ? ` ${damage}` : ""}`);
  return parts.length > 0 ? `; ${parts.join("; ")}` : "";
}

function titleCaseAnnotationLabel(value: string): string {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeAnnotationExpiry(expiresInSeconds: unknown): string | undefined {
  if (typeof expiresInSeconds !== "number" || !Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) return undefined;
  const seconds = Math.min(Math.max(5, Math.round(expiresInSeconds)), 60 * 60 * 24);
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function normalizeAnnotationColor(color: unknown): string {
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color.trim()) ? color.trim() : "#38bdf8";
}

export function sceneAnnotationAuditSummary(annotation: SceneAnnotation): Record<string, unknown> {
  const { sceneId, label, radius, snapToGrid, color, effectHint, expiresAt } = annotation;
  return { sceneId, visibility: annotation.visibility ?? "public", pointCount: annotation.points.length, radius,
    label, ...annotationDetails(annotation), snapToGrid, color, effectHint, expiresAt };
}
