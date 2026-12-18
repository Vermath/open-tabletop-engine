import { movementHitsWall } from "./movement-geometry.js";
import type { Actor, Campaign, Encounter, Scene, Token } from "./types.js";
import { tokenCenter } from "./vision.js";

export const encounterPlacementLimit = 100;

/** Older and custom profiles may omit this rule. Only an explicit opt-out disables it. */
export function campaignSurpriseEnabled(campaign: Pick<Campaign, "rulesProfile">): boolean {
  return campaign.rulesProfile?.toggles["initiative.surprise"] !== false;
}

export function encounterThreatId(actor?: Actor): string | undefined {
  if (actor?.type !== "monster") return undefined;
  const monster = actor.data.monster;
  if (!monster || typeof monster !== "object" || !("threatId" in monster)) return undefined;
  return typeof monster.threatId === "string" ? monster.threatId : undefined;
}

/** Only a hostile, linked instance of the requested monster on the chosen
 * scene fills a slot. Extra or unrelated tokens stay where the GM left them. */
export function encounterRoster(
  scene: Pick<Scene, "id" | "campaignId">,
  encounter: Pick<Encounter, "tokenIds" | "threats" | "systemId">,
  tokens: readonly Token[],
  actors: readonly Actor[],
) {
  const links = new Set(encounter.tokenIds);
  const monsters = new Map(actors.filter((actor) =>
    actor.campaignId === scene.campaignId && actor.systemId === encounter.systemId && actor.type === "monster",
  ).map((actor) => [actor.id, actor]));
  const available = new Map<string, Token[]>();
  const linked = new Set<string>();
  for (const token of tokens) {
    if (token.sceneId !== scene.id || !links.has(token.id) || linked.has(token.id)) continue;
    linked.add(token.id);
    if (token.layer === "map" || token.disposition !== "hostile") continue;
    const id = encounterThreatId(monsters.get(token.actorId ?? ""));
    if (!id) continue;
    const matches = available.get(id) ?? [];
    matches.push(token);
    available.set(id, matches);
  }
  const placed: Token[] = [];
  const missing: Array<{ id: string; count: number }> = [];
  for (const { id, count } of encounter.threats ?? []) {
    const matches = (available.get(id) ?? []).slice(0, count);
    placed.push(...matches);
    if (matches.length < count) missing.push({ id, count: count - matches.length });
  }
  return { placed, missing, excluded: linked.size - placed.length };
}

type Footprint = Pick<Token, "x" | "y" | "width" | "height">;
const margin = 1e-7;

export function encounterTokenFits(scene: Pick<Scene, "width" | "height">, { x, y, width, height }: Footprint) {
  return x >= 0 && y >= 0 && width > 0 && height > 0 &&
    x + width <= scene.width + margin && y + height <= scene.height + margin;
}

/** Coordinates are the top-left corner, including on hex and diamond maps.
 * Callers provide the scene's non-map tokens and any already proposed slots. */
export function encounterSlotClear(scene: Pick<Scene, "walls" | "width" | "height">, slot: Footprint, occupied: readonly Footprint[]) {
  if (!encounterTokenFits(scene, slot)) return false;
  if (occupied.some((token) =>
    slot.x + slot.width > token.x + margin && token.x + token.width > slot.x + margin &&
    slot.y + slot.height > token.y + margin && token.y + token.height > slot.y + margin)) return false;
  const center = tokenCenter(slot);
  return !scene.walls.some((wall) => movementHitsWall(center, center, slot, wall));
}
