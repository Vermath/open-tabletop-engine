import { apiContractPolicy, type AreaSpellReceipt } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, type ChatMessage, type StoredAreaSpell } from "@open-tabletop/core";
import { areaSpellSeat, type SpellVisibility } from "./area-spell-access.js";
import type { AreaSpellContext } from "./area-spell-context.js";
import type { AreaResolution } from "./area-spell-resolution.js";
import { canReadSceneRecord } from "./campaign-record-access.js";
import { commitAreaRoots } from "./area-spell-record.js";
import { startMoonbeam, startSpellZone } from "./combat-zone-observation.js";
import type { CampaignRouteDependencies, MomentRouteDependencies } from "./campaign-route-types.js";
import { areaMoment, arrivalMoment, stepMoment } from "./map-moments.js";
import { moveTokensByRules, summonSpellToken } from "./spell-tokens.js";
import { dndRulesMutationUndoDescriptor } from "./recent-history.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { dispatchAreaImpact, dispatchRuleAction, reactionSpellEvents } from "./table-rule-actions.js";

function short(value: string) {
  return value.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").trim().slice(0, 72);
}

/** Only describe the player's own expenditure and pieces visible to that
 * seat. Never mirror the GM's overrides, target HP, hidden count or saves. */
function messages(
  store: StateStore, userId: string, pending: StoredAreaSpell, context: AreaSpellContext,
  resolution: AreaResolution, visible: SpellVisibility,
) {
  const { campaignId, spellName, review } = pending;
  const { result, costs } = resolution;
  const actor = context.caster;
  const scene = store.state.scenes.find(row => row.id === review.aim.sceneId && row.campaignId === campaignId)!;
  const pieces = new Map(store.state.tokens.filter(row => row.sceneId === scene.id).map(row => [row.id, row]));
  const slot = (actorId: string) => {
    const cost = costs.find(row => row.actorId === actorId)?.cost;
    return cost ? cost.label + " spent · " + cost.remaining + " left" : "No spell slot spent";
  };
  const whisper = (recipient: string, body: string): ChatMessage => createTimestamped("msg", {
    campaignId, userId, type: "whisper" as const, visibility: "whisper" as const, recipientUserIds: [recipient],
    body: body.slice(0, apiContractPolicy.chat.messageBodyMaxLength),
  });
  const owner = actor.ownerUserId && areaSpellSeat(store, campaignId, actor.ownerUserId);
  const casterToken = pieces.get(review.aim.casterTokenId)!;
  const player = owner && owner.role === "player" && canReadSceneRecord(store, owner.userId, scene) &&
    visible(store, owner.userId, campaignId, casterToken) ? owner.userId : undefined;
  const names: string[] = [];
  const targets = new Set<string>();
  for (const target of review.targets) {
    const token = pieces.get(target.tokenId);
    if (!token || (player && !visible(store, player, campaignId, token))) continue;
    targets.add(target.actorId);
    if (player && result.impacts.some(row => row.actorId === target.actorId)) names.push(short(token.name));
  }
  const hits = result.strikes?.filter(row => targets.has(row.actorId) && (row.outcome === "hit" || row.outcome === "critical-hit"))
    .reduce((sum, row) => sum + row.count, 0) ?? 0;
  const potentMiss = review.potent && result.strikes?.some(row => targets.has(row.actorId) &&
    (row.outcome === "miss" || row.outcome === "shielded"));
  const text = short(spellName) + " · " + (result.countered ? "interrupted" : result.strikes
    ? hits + (hits === 1 ? " hit" : " hits") + (player ? " in view" : "") + (potentMiss ? " · Potent Cantrip applies half damage on a miss" : "")
    : context.placed || context.profile.zone && (context.profile.harmless || context.profile.onCast) ? "cast"
    : result.components?.map(part => part.amount + " " + part.damageType).join(" + ") ?? result.damage + " " + review.damageType) +
    " · " + slot(actor.id) + (review.inCombat ? (context.spell.data.action !== "bonus" ? " · Action spent" : context.profile.piece === "summon" && !result.countered ? " · Bonus Action still free for its attack" : " · Bonus Action spent") : " · outside initiative");
  const pushed = result.impacts.filter(row => row.pushed && targets.has(row.actorId)).length;
  const entries = [whisper(player ?? userId, text + (pushed ? " · " + pushed + " pushed back" : "") + (names.length ? " · In view — " + names.join(", ") : ""))];
  for (const attempt of result.attempts) {
    const seat = context.reactors.get(attempt.actorId)?.participant;
    if (!seat) continue;
    const outcome = attempt.save.passed ? "the caster saved" : "spell interrupted";
    entries.push(whisper(seat.userId, "Counterspell · " + outcome + " · " + slot(attempt.actorId) +
      (review.inCombat ? " · Reaction spent" : " · outside initiative")));
  }
  for (const { actorId } of result.shields ?? []) {
    const seat = context.defenders.get(actorId)?.participant;
    if (seat) entries.push(whisper(seat.userId, "Shield · " + slot(actorId) +
      (review.inCombat ? " · Reaction spent · +5 AC until your next turn" : " · for this spell outside initiative")));
  }
  return entries;
}

/** All permissions and revisions have already been rechecked. Use the same
 * exact inverse as a prepared action for caster, reactors and recipients. */
export function commitAreaSpell(
  runtime: Pick<CampaignRouteDependencies, "store" | "broadcast"> & MomentRouteDependencies, userId: string, entry: StoredAreaSpell,
  context: AreaSpellContext, resolution: AreaResolution, visible: SpellVisibility,
): AreaSpellReceipt {
  const { store, broadcast } = runtime;
  const { campaignId, id } = entry;
  const { result, costs, used } = resolution;
  const notes = messages(store, userId, entry, context, resolution, visible);
  const { profile, placed, scene, casterToken } = context;
  const done = !result.countered;
  if (done && placed && profile.piece === "caster") runtime.showMoment(stepMoment(scene, casterToken, placed.center, profile.id));
  else if (!placed || result.countered) runtime.showMoment(areaMoment({
    campaignId, sceneId: entry.review.aim.sceneId, casterTokenId: entry.review.aim.casterTokenId,
    profile: context.profile, targets: entry.review.targets, result, footprints: context.footprints,
  }));
  const mutation = commitAreaRoots(runtime, userId, entry, context, resolution);
  if (mutation && profile.id === "moonbeam") startMoonbeam(store, context, result, mutation);
  const pieces = new Map(entry.review.targets.map(row => [row.actorId, row.tokenId]));
  const moves = done && placed && profile.piece === "caster" ? [{ tokenId: casterToken.id, x: placed.x, y: placed.y }]
    : result.impacts.flatMap(({ actorId, pushed }) => pushed ? [{ tokenId: pieces.get(actorId)!, x: pushed.x, y: pushed.y }] : []);
  if (moves.length) moveTokensByRules(runtime, userId, scene, moves, mutation);
  const summon = done && placed && profile.piece === "summon" ? summonSpellToken(runtime, scene, context.caster, casterToken, profile.id, placed) : undefined;
  if (summon) runtime.showMoment(arrivalMoment(scene, summon, casterToken, profile.id));
  startSpellZone(store, context, result, mutation, summon);
  store.state.chat.push(...notes);
  appendServerAuditLog(store, userId, {
    campaignId, action: "system.actor.areaSpell", targetType: "actor", targetId: context.caster.id,
    after: {
      id, authorId: entry.authorId, spellItemId: context.spell.id, aim: entry.review.aim, level: entry.review.level,
      rulings: entry.review.rulings, result, costs, rulesMutationId: mutation?.id,
      dice: used.map(roll => ({ id: roll.id, label: roll.label, actorId: roll.actorId })),
    },
  });
  for (const note of notes) broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: note.id, payload: note }));
  const eventId = mutation?.id ?? id;
  const reactions = [
    ...result.attempts.flatMap((attempt) => reactionSpellEvents(campaignId, eventId, attempt.actorId,
      context.caster.id, "Counterspell", context.reactors.get(attempt.actorId)?.action.rollId)),
    ...(result.shields ?? []).flatMap((shield) => reactionSpellEvents(campaignId, eventId, shield.actorId,
      shield.actorId, "Shield", context.defenders.get(shield.actorId)?.action.rollId)),
  ];
  if (result.countered) dispatchRuleAction(runtime, ...reactions);
  else dispatchAreaImpact(runtime, {
    campaignId, sourceActorId: context.caster.id, impacts: result.impacts, strikes: entry.review.directed?.unit === "dart" ? undefined : result.strikes, cast: true, ability: !!context.spell.data.homebrewAbility,
    rollId: context.action.rollId, itemId: context.spell.id, label: entry.spellName, eventId,
  }, reactions);
  return { id, status: result.countered ? "countered" : "applied", result, ...(mutation && { undo: dndRulesMutationUndoDescriptor(mutation) }) };
}
