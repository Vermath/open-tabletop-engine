import { createTimestamped, type Actor, type Combat, type CombatAction, type Item } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

const campaignId = "camp_demo", combatId = "cmb_capacity", systemId = "dnd-5e-srd";
const fighters = ["act_capacity_hero", "act_capacity_foe"] as const;
/** The hero belongs to a player, so its hits wait for the GM. */
const owners = ["usr_demo_player", "usr_demo_gm"] as const;
type Send = <T>(userId: string, path: string, options: { method: string; body: unknown; idempotencyKey: string }) => Promise<{ body: T; durationMs: number }>;

/** Two fighters who can trade blows for the whole workload. */
export function seedCapacityCombat({ state }: StateStore): void {
  for (const [index, id] of fighters.entries()) {
    state.actors.push(createTimestamped("act", {
      id, campaignId, systemId, ownerUserId: owners[index]!, type: "character", name: `Capacity fighter ${index + 1}`, permissions: {},
      data: { class: "Fighter", level: 1, attributes: { strength: 18, dexterity: 10, constitution: 10 }, hp: { current: 5_000, max: 5_000 } },
    }) satisfies Actor);
    state.items.push(createTimestamped("itm", {
      id: `itm_${id}_sword`, campaignId, systemId, actorId: id, type: "item", name: "Longsword",
      data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true },
    }) satisfies Item);
  }
  for (const combat of state.combats) if (combat.campaignId === campaignId) combat.active = false;
  state.combats.push(createTimestamped("cmb", {
    id: combatId, campaignId, active: true, round: 1, turnIndex: 0,
    combatants: fighters.map((id, index) => ({ id: `turn_${id}`, tokenId: `tok_capacity_${index + 1}`, actorId: id, name: `Capacity fighter ${index + 1}`, initiative: 20 - index, defeated: false })),
  }) satisfies Combat);
}

/** One full turn: the owner reviews the dice and submits that strike, the GM confirms a player's hit and passes the turn. */
export async function capacityTurn(store: StateStore, send: Send, turn: number): Promise<number[]> {
  const attacker = fighters[turn % 2]!, target = fighters[(turn + 1) % 2]!;
  const user = owners[turn % 2]!;
  const path = `/api/v1/campaigns/${campaignId}/systems/${systemId}/actors/${attacker}/roll`;
  const actor = store.state.actors.find((row) => row.id === attacker)!;
  const expectedUpdatedAt = actor.updatedAt;
  const review = await send<{ preparation?: { preparedPreviewKey: string } }>(user, path, {
    method: "POST", idempotencyKey: `capacity-strike-${turn}`,
    body: { rollId: `item-itm_${attacker}_sword-attack`, strike: true, consumeResources: true, targetActorId: target, prepare: true, expectedUpdatedAt },
  });
  const preparedPreviewKey = review.body.preparation?.preparedPreviewKey;
  if (!preparedPreviewKey) throw new Error(`Capacity strike ${turn} returned no reviewed dice`);
  const submitted = await send<{ combatAction?: Pick<CombatAction, "id"> }>(user, path,
    { method: "POST", idempotencyKey: `capacity-strike-${turn}-submit`, body: { preparedPreviewKey, expectedUpdatedAt } });
  const samples = [review.durationMs, submitted.durationMs];
  if (submitted.body.combatAction) {
    // Revisions are private to the GM, so the player's response leaves them out.
    const pending = store.state.combats.find((row) => row.id === combatId)!;
    const action = pending.actions!.find((row) => row.id === submitted.body.combatAction!.id)!;
    const confirmed = await send("usr_demo_gm", `/api/v1/combats/${combatId}/actions/${action.id}/confirm`, {
      method: "POST", idempotencyKey: `capacity-strike-${turn}-confirm`,
      body: { expectedUpdatedAt: pending.updatedAt, expectedActorUpdatedAt: action.expectedActorUpdatedAt, expectedItemUpdatedAt: action.expectedItemUpdatedAt },
    });
    samples.push(confirmed.durationMs);
  }
  const combat = store.state.combats.find((row) => row.id === combatId)!;
  const passed = await send("usr_demo_gm", `/api/v1/combats/${combatId}`, {
    method: "PATCH", idempotencyKey: `capacity-turn-${turn}`,
    body: { turnIndex: (turn + 1) % 2, round: 1 + Math.floor((turn + 1) / 2), expectedUpdatedAt: combat.updatedAt },
  });
  return [...samples, passed.durationMs];
}

/** Everything a fight adds that is kept to replay or undo it. */
export function capacityCombatBytes({ state }: StateStore): number {
  return Buffer.byteLength(JSON.stringify([
    state.combats.find((row) => row.id === combatId), state.dndRulesMutations, state.idempotencyRecords,
  ]));
}
