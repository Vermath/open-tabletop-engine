import type { Scene, SceneAnnotation } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "../api.js";
import { mapFrameKey } from "../map-frame.js";
import { seatStorageScope } from "../table-seat.js";
import { brushFromArea, templateSaveAbilities, type TemplateBrush } from "./aim.js";

export type Audience = "public" | "gm";
export interface TemplateSource { sceneId: string; areaId: string; stamp: string }
export interface TemplateChoice {
  source: TemplateSource;
  brush: TemplateBrush;
  private: boolean;
  unitsChanged: boolean;
}

export function mapCopyScope(seat: CampaignMemberInfo | undefined, target: Scene | undefined) {
  if (!seat?.active || !seatStorageScope(seat).every(Boolean) || !target || seat.campaignId !== target.campaignId || seat.user.id !== seat.userId ||
      !["owner", "gm", "assistant_gm"].includes(seat.role) || !seat.updatedAt ||
      !seat.permissions.includes("scene.read") || !seat.permissions.includes("scene.update")) return;
  return {
    target, canHide: seat.role !== "assistant_gm" && seat.permissions.includes("token.reveal"),
    stamp: JSON.stringify([...seatStorageScope(seat), seat.updatedAt, mapFrameKey(target)]),
  };
}

type Scope = NonNullable<ReturnType<typeof mapCopyScope>>;

/** Only inspect annotations on the seat's current server projection. No label,
 * group, point, effect, origin token or previous target goes into the brush. */
function choiceFor(scope: Scope, scene: Scene, area: SceneAnnotation): TemplateChoice | undefined {
  if (scene.campaignId !== scope.target.campaignId || scene.id === scope.target.id ||
      area.sceneId !== scene.id || area.kind !== "template" || !area.id || !area.updatedAt || area.expiresAt ||
      !area.radius || !Number.isFinite(area.radius) || area.radius <= 0 ||
      (area.visibility !== undefined && area.visibility !== "public" && !(area.visibility === "gm" && scope.canHide)) ||
      (area.templateShape !== undefined && !["circle", "cone", "line"].includes(area.templateShape)) ||
      (area.templateSaveAbility && !templateSaveAbilities.includes(area.templateSaveAbility)) ||
      (area.templateSaveDc !== undefined && (!Number.isInteger(area.templateSaveDc) || area.templateSaveDc < 1 || area.templateSaveDc > 40)) ||
      (area.templateDamageFormula && !/^[0-9dD+\-*/ ()]{1,48}$/.test(area.templateDamageFormula)) ||
      (area.templateDamageType && !/^[a-z ,/+-]{1,24}$/i.test(area.templateDamageType)) ||
      !/^#[a-f\d]{6}$/i.test(area.color)) return;
  const brush = brushFromArea(scene, area);
  const gridless = scope.target.gridType === "gridless";
  const unitsChanged = (scene.gridType === "gridless") !== gridless;
  if (unitsChanged) brush.distance = "";
  if (gridless || unitsChanged) brush.snap = false;
  const stamp = JSON.stringify([scope.stamp, scope.canHide, scene.createdAt, scene.updatedAt, scene.gridType, scene.gridSize,
    area.updatedAt, area.visibility, brush]);
  return { source: { sceneId: scene.id, areaId: area.id, stamp }, brush, unitsChanged, private: area.visibility === "gm" };
}

export function templateCatalog(scope: Scope, readable: readonly Scene[]) {
  return readable.flatMap((scene) => {
    if (scene.id === scope.target.id || scene.campaignId !== scope.target.campaignId) return [];
    const choices = (scene.annotations ?? []).flatMap((area) => {
      const choice = choiceFor(scope, scene, area);
      return choice ? [choice] : [];
    });
    return choices.length ? [{ sceneId: scene.id, name: scene.name, choices }] : [];
  });
}

export function currentTemplate(scope: Scope | undefined, readable: readonly Scene[], source: TemplateSource, audience: Audience) {
  if (!scope || (audience !== "public" && !(audience === "gm" && scope.canHide))) return;
  const scene = readable.find((item) => item.id === source.sceneId);
  const area = scene?.annotations?.find((item) => item.id === source.areaId);
  const next = scene && area && choiceFor(scope, scene, area);
  return next?.source.stamp === source.stamp ? next : undefined;
}
