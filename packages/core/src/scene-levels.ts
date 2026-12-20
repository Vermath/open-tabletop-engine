import type { Actor, Scene, SceneLevelLink, Token } from "./types.js";

/** A location consists only of reciprocal links inside the same campaign. */
export function pairedLink(from: Scene, link: SceneLevelLink, to: Scene): SceneLevelLink | undefined {
  if (from.id === to.id || from.campaignId !== to.campaignId || link.destinationSceneId !== to.id) return;
  return to.levels?.links.find((reverse) => reverse.id === link.id && reverse.destinationSceneId === from.id &&
    reverse.audience === link.audience && reverse.kind === link.kind);
}

export function linkedFloors(scenes: readonly Scene[], start: Scene): Map<string, Scene> {
  const floors = new Map([[start.id, start]]);
  if (!start.levels?.links.length) return floors;
  const byId = new Map(scenes.filter((scene) => scene.campaignId === start.campaignId).map((scene) => [scene.id, scene]));
  for (const floor of floors.values()) {
    for (const link of floor.levels?.links ?? []) {
      const destination = byId.get(link.destinationSceneId);
      if (destination && pairedLink(floor, link, destination)) floors.set(destination.id, destination);
    }
  }
  return floors;
}

/** Caller supplies the current campaign's eligible seats, never a client-claimed list. */
export function levelPartyMember(actors: readonly Actor[], campaignId: string, seats: ReadonlySet<string>): (token: Token) => boolean {
  const controlled = new Set(actors.filter((actor) => actor.campaignId === campaignId &&
    actor.ownerUserId && seats.has(actor.ownerUserId)).map((actor) => actor.id));
  return (token) => !token.hidden && (token.layer ?? "player") === "player" &&
    Boolean(token.ownerUserIds?.some((id) => seats.has(id)) || (token.actorId && controlled.has(token.actorId)));
}
