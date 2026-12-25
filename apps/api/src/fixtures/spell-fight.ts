import { randomUUID } from "node:crypto";
import type { AreaSpellAim, CombatZoneReceipt, DndRulesMutationUndoDescriptor } from "@open-tabletop/api-contracts";
import type { Token } from "@open-tabletop/core";
import type { LightMyRequestResponse } from "fastify";
import { expect } from "vitest";
import { campaign, gm, player, roll, table } from "./area-spells.js";

export const headers = (user = gm) => ({ "x-user-id": user, "idempotency-key": randomUUID() });

/** The caster acts first, then the guard. Both stand in one row of an open map. */
export async function fight(className = "Wizard") {
  const t = await table();
  const { state, scene, caster, origin, guard, app } = t;
  caster.data.class = className;
  caster.data.spellSlots = Object.fromEntries([1, 2, 3, 4, 5].map(level => ["level" + level, { current: 2, max: 2, recovery: "long" }]));
  caster.data.level = 9;
  guard.token.disposition = "hostile";
  origin.disposition = "friendly";
  const tracker = t.initiative();
  const member = (id: string) => tracker.combatants.find(row => row.tokenId === id)!;
  tracker.combatants = [member(origin.id), member(guard.token.id)];
  const combat = () => state.combats.find(row => row.id === tracker.id)!;
  const zone = () => state.combatZones[0]!;
  const cast = async (spellId: string, aim: Partial<AreaSpellAim> = {}, user = player) => {
    const item = state.items.find(row => row.actorId === caster.id && row.data.compendiumId === spellId) ?? t.learn(caster, spellId);
    return t.success(user, { action: "aim", aim: { ...t.aim(item.data.level as number, item), ...aim } });
  };
  const advance = async () => {
    const current = combat();
    const turnIndex = (current.turnIndex + 1) % current.combatants.length;
    const response = await app.inject({ method: "PATCH", url: "/api/v1/combats/" + current.id, headers: headers(),
      payload: { turnIndex, round: current.round + Number(turnIndex === 0), expectedUpdatedAt: current.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const walk = async (token: Token, x: number, y = token.y, user = gm) => {
    const response = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + token.id, headers: headers(user), payload: { x, y, expectedUpdatedAt: token.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const undo = ({ mutationId, ...payload }: DndRulesMutationUndoDescriptor, user = gm): Promise<LightMyRequestResponse> => app.inject({
    method: "POST", url: campaign + "/dnd/rules-mutations/" + mutationId + "/undo", headers: headers(user), payload,
  });
  const area = async (body: object, status = 200) => {
    const response = await app.inject({ method: "POST", url: campaign + "/combat-zones", headers: headers(), payload: {
      expectedUserId: gm, id: zone().id, expectedUpdatedAt: zone().updatedAt,
      expectedCombatUpdatedAt: combat().updatedAt, expectedSceneUpdatedAt: scene.updatedAt, ...body,
    } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(status);
    return response.json() as CombatZoneReceipt;
  };
  const settle = async (rulings: object) => {
    const triggerId = zone().pending[0]!.id;
    await area({ action: "review", triggerId, rulings });
    return area({ action: "apply", triggerId });
  };
  const endConcentration = async () => {
    const url = "/api/v1/actors/" + caster.id + "/concentration/end";
    const preview = await app.inject({ method: "POST", url, headers: headers(), payload: { prepare: true } });
    expect(preview.statusCode, preview.body.slice(0, 200)).toBe(200);
    const { preparedPreviewKey, revisions } = preview.json().preparation;
    const end = await app.inject({ method: "POST", url, headers: headers(), payload: {
      preparedPreviewKey, expectedActorUpdatedAt: revisions.actorUpdatedAt, expectedCombatUpdatedAt: revisions.combatUpdatedAt,
    } });
    expect(end.statusCode, end.body.slice(0, 200)).toBe(200);
    return end.json() as { undo: DndRulesMutationUndoDescriptor };
  };
  const strike = async (spellId: string, ruling: object = { natural: 15, total: 25, damage: 4 }) => {
    const { token } = guard;
    const targets = [{ tokenId: token.id, count: 1, expectedUpdatedAt: token.updatedAt }];
    await cast(spellId, { point: { x: token.x + 25, y: token.y + 25 }, assignments: targets });
    return t.success(gm, roll(await t.pending(), { note: "Table dice", targets: [{ actorId: "guard", strikes: [{ index: 1, ...ruling }] }] }, true));
  };
  return { ...t, combat, zone, cast, advance, walk, undo, area, settle, endConcentration, strike };
}
