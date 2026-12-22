import type { Actor, DiceRoll } from "@open-tabletop/core";
import { dnd5eSrdNaturalD20FromRollTerms, stellarFrontiersAttackHits } from "@open-tabletop/system-sdk";
import { actorItems, canReadActorPrivateDataById, canReadSceneRecord } from "./campaign-record-access.js";
import type { RulesTokenVisibility } from "./rules-review-seat.js";
import type { StateStore } from "./store.js";

export interface SystemAttackOutcome { targetActorId: string; hit: boolean }

/** A player can only test a creature whose sheet or token they can already see. */
export function mayTargetActor(store: StateStore, userId: string, target: Actor, visible: RulesTokenVisibility): boolean {
  if (canReadActorPrivateDataById(store, userId, target.campaignId, target.id)) return true;
  const scenes = new Set(store.state.scenes.filter((scene) => scene.campaignId === target.campaignId && canReadSceneRecord(store, userId, scene)).map((scene) => scene.id));
  return store.state.tokens.some((token) => token.actorId === target.id && scenes.has(token.sceneId) && visible(store, userId, target.campaignId, token));
}

/** Compares one roll with each target's Defense. The number itself stays with the GM. */
export function systemAttackOutcomes(store: StateStore, targets: Actor[], roll: Pick<DiceRoll, "total" | "terms">): SystemAttackOutcome[] {
  const natural = dnd5eSrdNaturalD20FromRollTerms(roll.terms);
  return targets.map((target) => ({ targetActorId: target.id, hit: stellarFrontiersAttackHits(target, actorItems(store, target), roll.total, natural) }));
}

export function attackSummary(store: Pick<StateStore, "state">, outcomes: SystemAttackOutcome[]): string {
  return outcomes.map(({ targetActorId, hit }) => ` · ${hit ? "Hits" : "Misses"} ${store.state.actors.find((actor) => actor.id === targetActorId)?.name ?? "the target"}`).join("");
}
