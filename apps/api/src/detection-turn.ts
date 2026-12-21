import { dnd5eSrdClassLevel, resolveDnd5eSrdAction } from "@open-tabletop/system-sdk";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import type { DetectionAccess } from "./detection.js";
import { rememberRulesMutation } from "./recent-history.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

type Spend = "action" | "bonusAction";
type Cost = { blocked: string; data?: never } | { blocked?: never; data: DetectionAccess["actor"]["data"] };

/** Only the active, visible combatant on this exact piece can pay a cost.
 * The ordinary private check remains usable outside the action economy. */
export function detectionTurn(store: StateStore, access: DetectionAccess) {
  const { actor, token, campaignId, userId } = access;
  const combat = store.state.combats.find(row => row.campaignId === campaignId && row.active);
  const current = combat?.combatants[combat.turnIndex];
  if (!combat || !current || current.actorId !== actor.id || current.tokenId !== token.id || current.defeated ||
      (current.hidden && !canCampaign(store, userId, campaignId, "combat.manage"))) return;

  const items = actorItems(store, actor);
  const prepare = (kind: Spend): Cost => {
    // The sheet ledger records only the resource use. The check, its dice and
    // any information about concealed observers stay in the private record.
    const resolved = resolveDnd5eSrdAction({
      actor, items, combat, options: { commit: false },
      roll: { id: "private-check", label: "Private check", formula: "0", metadata: {
        action: kind === "action" ? "Action" : "Bonus Action",
      } },
    });
    if (resolved.blocked) return { blocked: resolved.blocked.reason };
    const [update] = resolved.actorUpdates;
    if (!update || update.actorId !== actor.id || resolved.actorUpdates.length !== 1 ||
        resolved.itemUpdates.length || resolved.pendingChoice || resolved.action.kind !== kind) {
      return { blocked: "Review the turn and resolve this action with the GM." };
    }
    return { data: update.after };
  };
  const action = prepare("action");
  const bonusAction = dnd5eSrdClassLevel(actor, "Rogue") >= 2 ? prepare("bonusAction") : undefined;
  return {
    binding: [combat.id, combat.updatedAt, current.id, combat.round, combat.turnIndex],
    review: {
      round: combat.round, ...(action.blocked && { actionBlocked: action.blocked }),
      ...(bonusAction && { cunningAction: bonusAction.blocked ? { blocked: bonusAction.blocked } : {} }),
    },
    action, bonusAction,
  };
}

export function spendDetectionAction(store: StateStore, { campaignId, actor, userId }: DetectionAccess, revision: string, kind: Spend, data: DetectionAccess["actor"]["data"]) {
  const before = { data: actor.data, revision: actor.updatedAt };
  actor.data = data;
  actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
  const change = rememberRulesMutation(store.state, {
    campaignId, kind: "action", preparedPreviewKey: revision, committedByUserId: userId,
    roots: { actors: [{ actorId: actor.id, before, afterRevision: actor.updatedAt }], items: [] },
  });
  appendServerAuditLog(store, userId, {
    campaignId, action: "system.actor.privateCheckCost", targetType: "actor", targetId: actor.id,
    before: { updatedAt: before.revision }, after: { updatedAt: actor.updatedAt, kind, mutationId: change.id },
  });
}
