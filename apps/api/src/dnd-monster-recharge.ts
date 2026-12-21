import { createEvent, type Actor, type Combat, type DiceRoll, type EngineEvent } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdMonsterActionRolls, dnd5eSrdRechargeProfile } from "@open-tabletop/system-sdk";
import { canCampaign } from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { makeTableRoll } from "./table-roll.js";

/** Call only on an accepted combat start or forward turn. The normal
 * progression owns its staged actor updates. A new combat has no such
 * staging, so this function also handles the opening actor's revision. */
export function checkMonsterRecharge(store: StateStore, userId: string, combat: Combat, progressionActors?: Actor[]) {
  const active = combat.combatants[combat.turnIndex];
  if (!combat.active || !active?.actorId || active.defeated) return;
  const { campaignId, round } = combat;
  const actor = (progressionActors ?? store.state.actors).find(row =>
    row.id === active.actorId && row.campaignId === campaignId && row.systemId === DND_5E_SRD_SYSTEM_ID);
  if (!actor || !isRecord(actor.data.rulesEngine) || !isRecord(actor.data.rulesEngine.recharge)) return;
  const state = actor.data.rulesEngine.recharge;
  if (!canCampaign(store, userId, campaignId, "actor.update") || !canCampaign(store, userId, campaignId, "actor.readPrivate") ||
      !canCampaign(store, userId, campaignId, "dice.roll")) return;

  const rolls: DiceRoll[] = [];
  // Only a matching, still-present action can supply the d6 threshold.
  // Ignore obsolete ledger entries, custom rulings and daily/rest pools.
  for (const action of dnd5eSrdMonsterActionRolls(actor)) {
    const current = state[action.id];
    if (!isRecord(current) || current.available !== false || typeof current.recharge !== "string" ||
        current.recharge !== action.metadata?.recharge) continue;
    const profile = dnd5eSrdRechargeProfile(current.recharge);
    if (profile?.kind !== "roll" || !profile.minimumRoll || !profile.maximumRoll) continue;
    const prior = current.turnCheck;
    // Stepping back and forward must neither reroll a failed check nor
    // give a second chance to a monster that just spent its initial use.
    if (isRecord(prior) && prior.combatId === combat.id && typeof prior.round === "number" && prior.round >= round) continue;
    if (current.spentCombatId === combat.id && typeof current.spentRound === "number" && current.spentRound >= round) continue;

    const label = action.label.replace(/ (?:Effect|Damage)$/, "");
    const roll = makeTableRoll({
      campaignId, userId, visibility: "gm_only", formula: "1d6",
      label: `${actor.name} · ${label} recharge ${profile.label} · Round ${round}`,
    });
    roll.actorId = actor.id;
    const available = roll.total >= profile.minimumRoll && roll.total <= profile.maximumRoll;
    state[action.id] = {
      ...current, available, lastCheck: roll.total, checkedAt: roll.createdAt,
      turnCheck: { combatId: combat.id, round, label, rollId: roll.id, total: roll.total, succeeded: available },
    };
    rolls.push(roll);
  }
  if (!rolls.length) return;
  store.state.rolls.push(...rolls);
  if (!progressionActors) actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
  return (broadcast: (event: EngineEvent) => void) => {
    if (!progressionActors) broadcastActorUpdated(broadcast, actor);
    for (const roll of rolls) broadcast(createEvent({
      campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll,
    }));
  };
}
