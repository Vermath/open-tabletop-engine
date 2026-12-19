import type { Actor, MapAsset, PermissionName, Token } from "@open-tabletop/core";

/** Public roster identities and control of a token do not grant the linked sheet. */
export function canReadActorSheet(actor: Actor, userId: string, permissions?: readonly PermissionName[]): boolean {
  if (!userId || !permissions?.includes("actor.read") || ("redacted" in actor && actor.redacted === true)) return false;
  return actor.ownerUserId === userId || permissions.includes("actor.readPrivate") ||
    actor.permissions?.[userId]?.includes("actor.readPrivate") === true;
}

export function canExportCharacter(actor: Actor, userId: string, permissions?: readonly PermissionName[]) {
  return actor.type === "character" && canReadActorSheet(actor, userId, permissions);
}

export function actorForSelection(actors: Actor[], selectedActorId: string, selectedToken: Pick<Token, "actorId"> | undefined, activeSystemId: string | undefined): Actor | undefined {
  if (selectedToken) return selectedToken.actorId ? actors.find((actor) => actor.id === selectedToken.actorId) : undefined;
  return actors.find((actor) => actor.id === selectedActorId)
    ?? actors.find((actor) => actor.systemId === activeSystemId)
    ?? actors[0];
}

export function isAdversaryActor(actor: Actor, tokens: Token[]): boolean {
  if (isActorMarkedAdversary(actor)) return true;
  return tokens.some((token) => token.actorId === actor.id && token.disposition === "hostile");
}

export function campaignParty(actors: Actor[], tokens: Token[]) {
  const hostile = new Set(tokens.filter((token) => token.disposition === "hostile").map((token) => token.actorId));
  return actors.filter((actor) => !isActorMarkedAdversary(actor) && !hostile.has(actor.id));
}

/** Party membership is campaign-wide. Enemy rows and token art belong to the
 * selected scene only, including when an actor has different art on each map. */
export function actorRoster(actors: Actor[], tokens: Token[], sceneId: string | undefined, assets: MapAsset[]) {
  const sceneHostile = new Set<string>();
  const placed = new Map<string, Token>();
  for (const token of tokens) {
    if (!token.actorId) continue;
    if (!sceneId || token.sceneId !== sceneId || token.layer === "map") continue;
    if (token.disposition === "hostile") sceneHostile.add(token.actorId);
    if (!placed.has(token.actorId)) placed.set(token.actorId, token);
  }
  const partyActors = campaignParty(actors, tokens);
  const adversaryActors = actors.filter((actor) => placed.has(actor.id) && (isActorMarkedAdversary(actor) || sceneHostile.has(actor.id)));
  const portraits = new Map<string, MapAsset>();
  for (const asset of assets) {
    if (asset.mimeType.startsWith("image/") && asset.lifecycle?.status !== "deleted") portraits.set(asset.id, asset);
  }
  return { partyActors, adversaryActors, placed, portraits };
}

export function rosterVitals(actor: Actor, token: Token | undefined, viewerId: string, manageCombat: boolean) {
  if (canShowVitals(actor, token, viewerId, manageCombat)) return actorHealth(actor);
}

export function canShowVitals(actor: Actor | undefined, token: Token | undefined, viewerId: string, manageCombat: boolean) {
  return manageCombat || Boolean(viewerId && (actor?.ownerUserId === viewerId || token?.ownerUserIds?.includes(viewerId)));
}

/** Only use the viewer's projected sheet. A missing maximum cannot imply full health. */
export function actorHealth(actor?: Actor) {
  if (!actor) return;
  const { current, max } = recordValue(actor.data.hp);
  if (typeof current !== "number" || typeof max !== "number" || !Number.isFinite(current) || !Number.isFinite(max) || max <= 0) return;
  return { current, max, ratio: Math.max(0, Math.min(1, current / max)) };
}

function isActorMarkedAdversary(actor: Actor): boolean {
  const type = actor.type.toLowerCase();
  if (type === "monster" || type === "adversary" || type === "enemy") return true;
  const data = recordValue(actor.data);
  const role = stringValue(data.role)?.toLowerCase() ?? stringValue(data.category)?.toLowerCase();
  return role === "adversary" || role === "enemy" || role === "monster";
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
