import { createEvent, createTimestamped, tokenElevation, type Actor, type Scene, type StoredCombatZone, type Token } from "@open-tabletop/core";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

type Runtime = Pick<CampaignRouteDependencies, "store" | "broadcast">;

const names: Record<string, string> = { "conjure-animals": "Spectral pack", "spiritual-weapon": "Spiritual Weapon" };

/** Nothing on this piece can be hurt, so it has no sheet. Its caster's player can drag it. */
export function summonSpellToken(
  { store, broadcast }: Runtime, scene: Scene, caster: Actor, casterToken: Token, spellId: string, frame: { x: number; y: number; width: number; height: number },
): Token {
  const token: Token = createTimestamped("tok", {
    sceneId: scene.id, name: names[spellId] ?? "Summoned", x: frame.x, y: frame.y, width: frame.width, height: frame.height,
    rotation: 0, elevation: tokenElevation(casterToken), layer: casterToken.layer ?? "player", hidden: casterToken.hidden, locked: false,
    visionEnabled: false, visionRadius: 0, disposition: casterToken.disposition,
    ownerUserIds: caster.ownerUserId ? [caster.ownerUserId] : casterToken.ownerUserIds ?? [],
    notes: "", conditions: [], auras: [], targetedByUserIds: [], metadata: {},
  });
  store.state.tokens.push(token);
  broadcast(createEvent({ campaignId: scene.campaignId, type: "token.created", targetId: token.id, payload: token }));
  return token;
}

/** The piece leaves with its spell. The zone keeps it, in case an undo brings the spell back. */
export function retireSummon({ store, broadcast }: Runtime, campaignId: string, tokenId: string, zone?: StoredCombatZone) {
  const token = store.state.tokens.find((row) => row.id === tokenId);
  if (!token) return;
  if (zone) zone.summon = token;
  store.state.tokens = store.state.tokens.filter((row) => row !== token);
  store.state.detectionChecks = store.state.detectionChecks.filter((row) => row.tokenId !== tokenId);
  store.state.tokenFaceSets = store.state.tokenFaceSets.filter((row) => row.tokenId !== tokenId);
  broadcast(createEvent({ campaignId, type: "token.deleted", targetId: tokenId, payload: token }));
}

export function recallSummon({ store, broadcast }: Runtime, zone: StoredCombatZone) {
  const token = zone.summon;
  if (!token) return;
  delete zone.summon;
  if (store.state.tokens.some((row) => row.id === token.id)) return;
  token.updatedAt = nextRevisionTimestamp(token.updatedAt);
  store.state.tokens.push(token);
  broadcast(createEvent({ campaignId: zone.campaignId, type: "token.created", targetId: token.id, payload: token }));
}
