import {
  isPointVisibleInSceneVision, levelPartyMember, linkedFloors, tokenCenter, type EngineState, type Scene, type SceneLevelArea,
  type SceneLevelLink, type SceneLevelOffer, type SceneLevels, type Token, type VisionSnapshot,
} from "@open-tabletop/core";

export const maxLevelLinks = 32;
const linkKeys = new Set(["id", "kind", "label", "audience", "destinationSceneId", "x", "y", "width", "height"]);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function coordinate(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= 100_000;
}

export function fitsLevelArea(area: SceneLevelArea, width: number, height: number): boolean {
  return area.x + area.width <= width && area.y + area.height <= height;
}

export function validLevelLink(value: unknown, width: number, height: number): value is SceneLevelLink {
  if (!record(value) || Object.keys(value).some((key) => !linkKeys.has(key))) return false;
  if (typeof value.id !== "string" || !/^[\w:-]{1,160}$/.test(value.id)) return false;
  if (value.kind !== "stairs" && value.kind !== "portal") return false;
  if (value.audience !== "gm" && value.audience !== "players") return false;
  if (typeof value.label !== "string" || !value.label.trim() || value.label.length > 60) return false;
  if (typeof value.destinationSceneId !== "string" || !value.destinationSceneId.trim()) return false;
  return coordinate(value.x, 0) && coordinate(value.y, 0) && coordinate(value.width, 1) && coordinate(value.height, 1) &&
    value.x + value.width <= width && value.y + value.height <= height;
}

/** Undo is local to a pair of live revisions. Never accept an inverse from an archive. */
export function validArchivedLevels(value: unknown, width: unknown, height: unknown): value is SceneLevels {
  if (!record(value) || Object.keys(value).some((key) => key !== "links" && key !== "arrivals")) return false;
  const { links, arrivals } = value;
  if (arrivals !== undefined && (!Array.isArray(arrivals) || arrivals.some((id) => typeof id !== "string" || !id) || new Set(arrivals).size !== arrivals.length)) return false;
  return Array.isArray(links) && links.length > 0 && links.length <= maxLevelLinks && typeof width === "number" && typeof height === "number" &&
    links.every((link) => validLevelLink(link, width, height)) && new Set(links.map((link) => link.id)).size === links.length;
}

export { pairedLink } from "@open-tabletop/core";

export function levelParty(state: EngineState, campaignId: string, userId?: string): (token: Token) => boolean {
  const active = new Set(state.users.filter((user) => !user.disabledAt).map((user) => user.id));
  const members = new Set(state.members.filter((member) => member.campaignId === campaignId && member.role === "player" &&
    active.has(member.userId) && (!userId || userId === member.userId)).map((member) => member.userId));
  return levelPartyMember(state.actors, campaignId, members);
}

/** Connectivity defines one location, without exposing disconnected draft scenes. */
export function activeLocation(state: EngineState, campaignId: string): Map<string, Scene> {
  const active = state.scenes.find((scene) => scene.campaignId === campaignId && scene.active);
  if (!active?.levels?.links.length) return new Map();
  return linkedFloors(state.scenes, active);
}

/** Connecting a map cannot reveal pre-placed copies of a player's token. Only
 * committed arrivals on reachable floors count. Recheck ownership on every read. */
export function seatFloors(state: EngineState, campaignId: string, userId: string): Set<string> | undefined {
  const location = activeLocation(state, campaignId);
  if (location.size < 2) return;
  const admitted = new Map<string, Set<string>>();
  for (const floor of location.values()) admitted.set(floor.id, new Set(floor.levels?.arrivals));
  const controls = levelParty(state, campaignId, userId);
  const result = new Set<string>();
  for (const token of state.tokens) {
    const floor = location.get(token.sceneId);
    if (floor && (floor.active || admitted.get(floor.id)?.has(token.id)) && controls(token)) result.add(floor.id);
  }
  return result.size ? result : undefined;
}

/** A traveller must opt in from a visible endpoint with their own unlocked
 * piece. Sending a name and an opaque link ID avoids disclosing the landing. */
export function levelOffers(state: EngineState, scene: Scene, vision: VisionSnapshot): SceneLevelOffer[] {
  if (!scene.levels?.links.length || !activeLocation(state, scene.campaignId).has(scene.id)) return [];
  const owns = levelParty(state, scene.campaignId, vision.userId);
  const links = scene.levels.links.filter((link) => link.audience === "players");
  const offers: SceneLevelOffer[] = [];
  for (const token of state.tokens) {
    if (token.sceneId !== scene.id || token.locked || !owns(token)) continue;
    const point = tokenCenter(token);
    const inside = links.filter(({ x, y, width, height }) =>
      point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height);
    if (!inside.length || !isPointVisibleInSceneVision(point, { ...vision, visibilityMode: scene.visibilityMode })) continue;
    for (const link of inside) offers.push({ tokenId: token.id, linkId: link.id, label: link.label, kind: link.kind });
  }
  return offers;
}
