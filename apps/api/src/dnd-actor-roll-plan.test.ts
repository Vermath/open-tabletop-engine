import { expect, it, vi } from "vitest";
import { actorItems } from "./campaign-record-access.js";
import { planDndActorRoll } from "./dnd-actor-roll-plan.js";
import { duel, player, request } from "./fixtures/strike-duel.js";
import { systemQuickRolls } from "./system-catalog.js";

it("plans a strike before drawing dice or mutating the table and retains error precedence", async () => {
  const { store, actor: byId, generated } = await duel(17);
  const actor = byId("hero");
  const items = actorItems(store, actor);
  const quickRolls = systemQuickRolls(actor, items);
  const sightForRequest = vi.fn(() => { throw new Error("Unexpected map query"); });
  const input = {
    store, userId: player, actor, items, quickRolls, sightForRequest, targetActorsForResolution: [byId("foe")],
    resolvedRollDefinition: quickRolls.find(({ id }) => id === request.rollId)!,
    activeCombat: store.state.combats[0], effectRequested: true, actionOptions: {},
    actionBody: { ...request, prepare: true },
  };
  const before = structuredClone(store.state);
  expect(planDndActorRoll({ ...input, actionBody: { ...input.actionBody, controlledCreature: { sceneId: " " } } }))
    .toEqual({ status: 400, error: "controlledCreature.sceneId must be a non-empty string" });
  expect(planDndActorRoll(input)).toEqual({ status: 400, error: "Preparing a consequential D&D action requires an Idempotency-Key header" });
  expect(planDndActorRoll({ ...input, actionBody: request })).toEqual({
    status: 409, error: "Consequential D&D actions must be prepared and reviewed before commit",
  });
  const plan = planDndActorRoll({ ...input, idempotencyKey: "review-strike" });
  expect(plan).toMatchObject({
    resolutionInput: { options: { commit: true, consumeResources: true }, targets: [{ actor: { id: "foe" } }] },
    strike: { roll: { id: "item-sword-damage" } },
    resolution: { commitMode: "commit", rolls: [{ rollId: request.rollId }] },
  });
  expect(sightForRequest).not.toHaveBeenCalled();
  expect(generated).not.toHaveBeenCalled();
  expect(store.state).toEqual(before);
});
