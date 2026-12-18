import { templateConePointList, type SceneAnnotation } from "@open-tabletop/core";

export { templateConePointList };

export function templateConePoints(annotation: SceneAnnotation): string | undefined {
  return templateConePointList(annotation)
    ?.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`)
    .join(" ");
}
