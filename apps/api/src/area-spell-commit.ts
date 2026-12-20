import { apiContractPolicy, type AreaSpellReceipt } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, type ChatMessage, type StoredAreaSpell } from "@open-tabletop/core";
import { areaSpellSeat, type SpellVisibility } from "./area-spell-access.js";
import type { AreaSpellContext } from "./area-spell-context.js";
import type { AreaResolution } from "./area-spell-resolution.js";
import { canReadSceneRecord } from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { dndRulesMutationUndoDescriptor, rememberRulesMutation } from "./recent-history.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { dispatchRuleAction } from "./table-rule-actions.js";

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
  const text = short(spellName) + " · " + (result.countered ? "interrupted" : result.damage + " " + review.damageType) +
    " · " + slot(actor.id) + (review.inCombat ? " · Action spent" : " · outside initiative");
  const owner = actor.ownerUserId && areaSpellSeat(store, campaignId, actor.ownerUserId);
  const casterToken = pieces.get(review.aim.casterTokenId)!;
  const player = owner && owner.role === "player" && canReadSceneRecord(store, owner.userId, scene) &&
    visible(store, owner.userId, campaignId, casterToken) ? owner.userId : undefined;
  const names: string[] = [];
  if (player) for (const hit of result.impacts) {
    const token = pieces.get(review.targets.find(row => row.actorId === hit.actorId)!.tokenId);
    if (token && visible(store, player, campaignId, token)) names.push(short(token.name));
  }
  const entries = [whisper(player ?? userId, text + (names.length ? " · In view — " + names.join(", ") : ""))];
  for (const attempt of result.attempts) {
    const seat = context.reactors.get(attempt.actorId)?.participant;
    if (!seat) continue;
    const outcome = attempt.save.passed ? "the caster saved" : "spell interrupted";
    entries.push(whisper(seat.userId, "Counterspell · " + outcome + " · " + slot(attempt.actorId) +
      (review.inCombat ? " · Reaction spent" : " · outside initiative")));
  }
  return entries;
}

/** All permissions and revisions have already been rechecked. Use the same
 * exact inverse as a prepared action for caster, reactors and recipients. */
export function commitAreaSpell(
  runtime: Pick<CampaignRouteDependencies, "store" | "broadcast">, userId: string, entry: StoredAreaSpell,
  context: AreaSpellContext, resolution: AreaResolution, visible: SpellVisibility,
): AreaSpellReceipt {
  const { store, broadcast } = runtime;
  const { campaignId, id } = entry;
  const { result, costs, used } = resolution;
  const notes = messages(store, userId, entry, context, resolution, visible);
  const actors = resolution.actors.map(next => {
    const actor = context.actors.get(next.id)!;
    const before = { data: structuredClone(actor.data), revision: actor.updatedAt };
    actor.data = next.data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    return { actorId: actor.id, before, afterRevision: actor.updatedAt };
  });
  const tracker = context.combat;
  const combat = tracker && resolution.combat ? {
    combatId: tracker.id, before: structuredClone(tracker), afterRevision: nextRevisionTimestamp(tracker.updatedAt),
  } : undefined;
  if (combat) Object.assign(tracker!, resolution.combat, { updatedAt: combat.afterRevision });
  const mutation = actors.length || combat ? rememberRulesMutation(store.state, {
    campaignId, kind: "action", committedByUserId: userId, preparedPreviewKey: id,
    roots: { actors, items: [], ...(combat && { combat }) },
  }) : undefined;

  // Like party checks, keep fair rolls private, outside the public dice
  // stream. The adjudicator's audit associates each anonymous die with a job.
  const rolls = used.map(({ actorId: _, ...row }, index) => ({ ...row, userId, label: "Area spell · roll " + (index + 1) }));
  store.state.rolls.push(...rolls);
  store.state.chat.push(...notes);
  appendServerAuditLog(store, userId, {
    campaignId, action: "system.actor.areaSpell", targetType: "actor", targetId: context.caster.id,
    after: {
      id, authorId: entry.authorId, spellItemId: context.spell.id, aim: entry.review.aim, level: entry.review.level,
      rulings: entry.review.rulings, result, costs, rulesMutationId: mutation?.id,
      dice: used.map(roll => ({ id: roll.id, label: roll.label, actorId: roll.actorId })),
    },
  });
  for (const root of actors) broadcastActorUpdated(broadcast, context.actors.get(root.actorId)!);
  if (combat) broadcast(createEvent({ campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: tracker!.id, payload: tracker }));
  for (const note of notes) broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: note.id, payload: note }));
  if (!result.countered) dispatchRuleAction(runtime, {
    campaignId, sourceActorId: context.caster.id, targetActorIds: result.impacts.map(hit => hit.actorId),
    event: "spellCast", rollId: context.action.rollId, itemId: context.spell.id, label: entry.spellName, eventId: mutation?.id ?? id,
  });
  return { id, status: result.countered ? "countered" : "applied", result, ...(mutation && { undo: dndRulesMutationUndoDescriptor(mutation) }) };
}
