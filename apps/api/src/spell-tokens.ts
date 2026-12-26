import {
  createEvent, spellPlacement,
  type AreaSpellProfile, type DndRulesMutation, type Scene, type StoredCombatZone, type Token, type VisionPoint,
} from "@open-tabletop/core";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { observeZoneMoves } from "./combat-zone-observation.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { canMoveToken, rememberSceneSight } from "./scene-sight.js";
import type { StateStore } from "./store.js";

type Runtime = Pick<CampaignRouteDependencies, "store" | "broadcast">;

function shift(store: StateStore, scene: Scene, token: Token, to: VisionPoint) {
  // What the piece saw from both ends stays on its players' maps.
  rememberSceneSight(store, scene, [token]);
  token.x = to.x;
  token.y = to.y;
  token.updatedAt = nextRevisionTimestamp(token.updatedAt);
  rememberSceneSight(store, scene, [token]);
}

type Sight = StoredCombatZone["seen"][number];
const sameSight = (a: Sight, b: Sight) => a.round === b.round && a.turn === b.turn && a.actorId === b.actorId;

/** A step that never happened led nobody into a web. A save the GM already settled has its own undo. */
function withdrawContacts(store: StateStore, mutation: DndRulesMutation) {
  for (const { zoneId, contactIds, seen } of mutation.zoneContacts ?? []) {
    const zone = store.state.combatZones.find((row) => row.id === zoneId && row.campaignId === mutation.campaignId);
    if (!zone?.pending.some(({ id }) => contactIds.includes(id))) continue;
    zone.pending = zone.pending.filter(({ id }) => !contactIds.includes(id));
    zone.seen = zone.seen.filter((row) => !seen.some((added) => sameSight(added, row)));
    zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
  }
}

/** A push or a teleport moves the piece together with the sheets it belongs to.
 * The same undo that heals the damage also puts it back. */
export function moveTokensByRules(
  { store, broadcast }: Runtime, userId: string, scene: Scene, moves: ReadonlyArray<{ tokenId: string; x: number; y: number }>, mutation?: DndRulesMutation,
) {
  const done = moves.flatMap(({ tokenId, x, y }) => {
    const token = store.state.tokens.find((row) => row.id === tokenId && row.sceneId === scene.id);
    if (!token) return [];
    const before = { tokenId, x: token.x, y: token.y, updatedAt: token.updatedAt };
    shift(store, scene, token, { x, y });
    return [{ token, before }];
  });
  if (!done.length) return;
  if (mutation) mutation.tokenMoves = done.map(({ token, before: { tokenId, x, y } }) => ({ tokenId, x, y, afterRevision: token.updatedAt }));
  const waiting = new Map(store.state.combatZones.map((zone) => [zone.id, { pending: zone.pending.map(({ id }) => id), seen: zone.seen }]));
  observeZoneMoves(store, scene, {
    beforePositions: done.map((row) => row.before), changes: done.map(({ token }) => ({ token, x: token.x, y: token.y })),
  });
  if (mutation) {
    const contacts = store.state.combatZones.flatMap((zone) => {
      const before = waiting.get(zone.id);
      const contactIds = zone.pending.flatMap(({ id }) => before?.pending.includes(id) ? [] : [id]);
      const seen = zone.seen.filter((row) => !before?.seen.some((old) => sameSight(old, row)));
      return contactIds.length ? [{ zoneId: zone.id, contactIds, seen }] : [];
    });
    if (contacts.length) mutation.zoneContacts = contacts;
  }
  for (const { token } of done) {
    broadcast(createEvent({ campaignId: scene.campaignId, type: "token.moved", actorUserId: userId, targetId: token.id, payload: token }));
  }
}

export type TokenInverse = { problem: "moved" | "forbidden" } | { restore(): Token[] };

/** Never drag a piece back from somewhere it has since walked to. */
export function tokenMoveInverse(store: StateStore, userId: string, mutation: DndRulesMutation): TokenInverse {
  const rows: Array<{ token: Token; scene: Scene; x: number; y: number }> = [];
  for (const { tokenId, x, y, afterRevision } of mutation.tokenMoves ?? []) {
    const token = store.state.tokens.find((row) => row.id === tokenId);
    const scene = token && store.state.scenes.find((row) => row.id === token.sceneId && row.campaignId === mutation.campaignId);
    if (!token || !scene || token.updatedAt !== afterRevision) return { problem: "moved" };
    if (!canMoveToken(store, userId, mutation.campaignId, token)) return { problem: "forbidden" };
    rows.push({ token, scene, x, y });
  }
  return { restore: () => {
    withdrawContacts(store, mutation);
    return rows.map(({ token, scene, x, y }) => { shift(store, scene, token, { x, y }); return token; });
  } };
}

/** Occupied squares are judged by what the caster's player can see. Naming a
 * hidden creature's square would give it away. */
export function placeSpell(
  store: StateStore, scene: Scene, casterToken: Token, profile: AreaSpellProfile, point: VisionPoint, sees: (token: Token) => boolean,
) {
  return spellPlacement(scene, casterToken, profile, point, store.state.tokens.filter((token) => token.sceneId === scene.id && sees(token)));
}

export { recallSummon, retireSummon, summonSpellToken } from "./spell-summons.js";
