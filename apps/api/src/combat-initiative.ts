import { createTimestamped, type Actor, type ChatMessage, type DiceRoll, type Item, type Token } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, applyDnd5eSrdCalculationOverridesToRolls, dnd5eSrdInitiativeFormula, dnd5eSrdInitiativeRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { actorItems, canCampaign, canReadActorPrivateData } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export function isNpcInitiativeActor(actor: Actor): boolean {
  return actor.type === "npc" || actor.type === "monster";
}

export function isHiddenParticipant(token: Pick<Token, "hidden" | "layer"> | undefined) {
  return token?.hidden === true || token?.layer === "gm";
}

// Rolling another player's character requires an active GM seat as well as the
// ordinary sheet and dice permissions. Combat management alone is insufficient.
export function canRollCharacterInitiative(store: StateStore, userId: string, actor: Actor): boolean {
  const id = actor.campaignId;
  const seat = activeCampaignSeat(store.state, id, userId);
  return Boolean(seat && ["owner", "gm", "assistant_gm"].includes(seat.member.role) &&
    canCampaign(store, userId, id, "combat.manage") && canCampaign(store, userId, id, "actor.read") &&
    canCampaign(store, userId, id, "dice.roll") && canReadActorPrivateData(store, userId, id, actor));
}

// Build rolls and chat together. The caller persists them only after validating
// the entire roster. Never put sheet metadata into public chat or dice records.
export function combatInitiativeResult(store: StateStore, userId: string, actor: Actor, participant: {
  name: string; surprised: boolean; privateRoll: boolean;
}, inventory?: Item[]) {
  const campaignId = actor.campaignId;
  const { label: action, formula } = initiativeForActor(store, actor, participant.surprised, inventory);
  const { rolled, fairness } = rollFormulaWithFairness(formula);
  const label = `${participant.name} ${action}`;
  const visibility: DiceRoll["visibility"] = participant.privateRoll ? "gm_only" : "public";
  const roll = createTimestamped("roll", {
    campaignId, userId, actorId: actor.id, formula, label, visibility, terms: rolled.terms, total: rolled.total, fairness,
  }) satisfies DiceRoll;
  const message = createTimestamped("msg", {
    campaignId, userId, type: "roll" as const, body: `${label}: ${formula} = ${rolled.total}`, visibility, recipientUserIds: [], rollId: roll.id,
  }) satisfies ChatMessage;
  return { roll, message };
}

function initiativeForActor(store: StateStore, actor: Actor, surprised: boolean, inventory?: Item[]) {
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
    const items = inventory ?? actorItems(store, actor);
    const context = calculationOverrideContextForActor(store, actor, items);
    const base = dnd5eSrdInitiativeRoll(actor, items);
    const roll = context ? applyDnd5eSrdCalculationOverridesToRolls([base], context)[0]! : base;
    return { label: roll.label, formula: dnd5eSrdInitiativeFormula(roll, surprised) };
  }
  const modifier = genericInitiativeModifier(actor.data);
  return { label: "Initiative", formula: "1d20" + (modifier === 0 ? "" : modifier > 0 ? "+" + modifier : String(modifier)) };
}

function genericInitiativeModifier(data: Actor["data"]): number {
  const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const direct = finite(data.initiative);
  if (direct !== undefined) return Math.round(direct);
  const attributes = isRecord(data.attributes) ? data.attributes : data.abilities;
  if (!isRecord(attributes)) return 0;
  const dex = attributes.dexterity;
  if (isRecord(dex)) {
    const modifier = finite(dex.modifier) ?? finite(dex.mod);
    if (modifier !== undefined) return Math.round(modifier);
  }
  const score = isRecord(dex) ? finite(dex.score) ?? finite(dex.value) : finite(dex);
  return score === undefined ? 0 : Math.floor((score - 10) / 2);
}
