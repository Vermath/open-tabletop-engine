import { hashStableJson } from "./stable-json.js";

/** A rotated HTTP response cache must never turn a retry into another creation.
 * The first digest finds this user's request even if the record has since been
 * edited. Bind the original content to the same opaque key so a public ID does
 * not expose an independent fingerprint of private choices. */
export function creationIdentity(kind: "tbl" | "act" | "msg", campaignId: string, userId: string, key: string, input: unknown) {
  const scope = [campaignId, userId, key];
  const prefix = kind + "_" + hashStableJson(scope).slice(0, 32) + "_";
  return { prefix, id: prefix + hashStableJson([...scope, input]).slice(0, 32) };
}

const creationRoutes = new Set([
  "/api/v1/campaigns/:campaignId/rollable-tables",
  "/api/v1/campaigns/:campaignId/card-decks",
  "/api/v1/campaigns/:campaignId/systems/:systemId/characters",
]);

export function supportsCreationCheck(method: string, route: string | undefined) {
  return method === "POST" && !!route && creationRoutes.has(route);
}
