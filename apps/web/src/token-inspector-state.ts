import type { TokenPatchInput } from "@open-tabletop/api-contracts";
import type { Token } from "@open-tabletop/core";

export type InspectorField = "name" | "x" | "y" | "width" | "height" | "rotation" | "elevation";
export type InspectorPatch = Pick<TokenPatchInput,
  InspectorField | "actorId" | "imageAssetId" | "disposition" | "layer" | "locked" | "hidden" |
  "ownerUserIds" | "notes" | "conditions" | "auras"
>;

export type UpdateInspector = (patch: InspectorPatch) => Promise<boolean>;

/** A size change preserves the token's center, so it also writes its position. */
export function inspectorBasis(token: Token, field: keyof InspectorPatch) {
  switch (field) {
    case "width": case "height": return [token.width, token.height, token.x, token.y].join(",");
    case "elevation": return token.elevation ?? 0;
    case "ownerUserIds": return JSON.stringify([...(token.ownerUserIds ?? [])].sort());
    case "conditions": case "auras": return JSON.stringify(token[field] ?? []);
    case "notes": return token.notes ?? "";
    default: return token[field];
  }
}

/** An unrelated movement can be rebased. A queued edit must not overwrite a
 * change to one of the fields it is about to replace. */
export function checkInspectorEdit(before: Token, latest: Token | undefined, patch: InspectorPatch) {
  if (!latest || before.id !== latest.id || before.sceneId !== latest.sceneId || before.createdAt !== latest.createdAt) {
    throw new Error("The original token is no longer available.");
  }
  for (const field of Object.keys(patch) as (keyof InspectorPatch)[]) {
    if (inspectorBasis(before, field) === inspectorBasis(latest, field)) continue;
    const label = field === "conditions" || field === "auras" ? "Markers" :
      field === "ownerUserIds" ? "Owners" : field === "notes" ? "Token notes" : "Token settings";
    throw new Error(`${label} changed. Review this token and try again.`);
  }
  return latest;
}

export function applyDemoInspectorEdit(token: Token, patch: InspectorPatch): Token {
  const { actorId, imageAssetId, ...fields } = patch;
  return {
    ...token, ...fields,
    actorId: actorId === undefined ? token.actorId : actorId ?? undefined,
    imageAssetId: imageAssetId === undefined ? token.imageAssetId : imageAssetId ?? undefined,
    updatedAt: new Date().toISOString(),
  };
}
