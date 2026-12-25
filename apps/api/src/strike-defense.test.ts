import { createTimestamped, type Combat, type CombatAction, type Item } from "@open-tabletop/core";
import { dnd5eSrdShieldActive } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { base, campaignId, duel, gm, player, systemId } from "./fixtures/strike-duel.js";
import { verifyDiceRollRecord } from "./fair-dice.js";

type Duel = Awaited<ReturnType<typeof duel>>;
const observer = "usr_demo_observer";

function shield(t: Duel) {
  const foe = t.actor("foe");
  Object.assign(foe.data, {
    class: "Wizard", spellcasting: { ability: "intelligence", preparedSpells: ["shield"] },
    spellSlots: { level1: { current: 2, max: 2 } },
  });
  t.store.state.items.push(createTimestamped("itm", {
    id: "ward", campaignId, systemId, actorId: foe.id, name: "Shield", type: "spell",
    data: { compendiumId: "shield", action: "reaction", effectArmorClassBonus: 5, level: 1,
      blocksDamageFrom: ["magic-missile"], range: "self", prepared: true, known: true },
  }) satisfies Item);
}

async function incoming(t: Duel, options: object = {}, requester = gm) {
  const preview = await t.review(requester, options);
  expect(preview.statusCode, preview.body.slice(0, 300)).toBe(200);
  const committed = await t.apply(requester);
  expect(committed.statusCode, committed.body.slice(0, 300)).toBe(200);
  const current = () => t.store.state.combats[0]!.actions![0]!;
  const pending = current();
  expect(pending?.status, committed.body.slice(0, 250)).toBe("pending_gm");
  const url = "/api/v1/combats/fight/actions/" + pending.id;
  const expectedUpdatedAt = pending.expectedCombatUpdatedAt;
  const answer = (input: object, user = player, key = "reaction") =>
    t.post(url + "/defense", { expectedUserId: user, expectedUpdatedAt, ...input }, user, key);
  async function view(user: string) {
    const response = await t.app.inject({ method: "GET", url: base + "/combats", headers: { "x-user-id": user } });
    expect(response.statusCode).toBe(200);
    return (response.json() as Combat[]).find(row => row.id === "fight")!.actions![0]!;
  }
  return { committed, current, pending, answer, view, url };
}

const cast = { choice: "shield", slot: 1 };
function damage(action: CombatAction) {
  return action.effects?.find(effect => effect.type === "damage")?.amount ?? 0;
}

function graze(t: Duel, hp: number) {
  shield(t);
  t.actor("foe").ownerUserId = player;
  Object.assign(t.actor("foe").data, {
    hp: { current: hp, max: 30 },
    rulesEngine: { concentration: { rollId: "hidden", sourceActorId: "foe", targetActorIds: [], startedAt: t.actor("foe").updatedAt } },
  });
  t.actor("hero").data.weaponMasteries = [{ weaponId: "sword", mastery: "graze", className: "Fighter", source: "SRD 5.2.1" }];
  t.store.state.items.find(row => row.id === "sword")!.data.mastery = "graze";
}

describe("reactions to reviewed strikes", () => {
  it.each([30, 5])("applies Shield before Graze, including one private concentration save with %i HP", async (hp) => {
    const t = await duel(7, 2);
    graze(t, hp);
    const { current, pending, answer } = await incoming(t, { weaponMastery: { use: true } });
    expect(pending.criticalOutcomes?.[0]?.outcome).toBe("hit");
    expect(t.generated).toHaveBeenCalledTimes(hp === 30 ? 3 : 2);
    const defended = await answer(cast);
    expect(defended.statusCode, defended.body.slice(0, 300)).toBe(200);
    expect(current().criticalOutcomes?.[0]?.outcome).toBe("miss");
    expect(current().rolls).toEqual(pending.rolls.slice(0, 1));
    expect(damage(current())).toBe(4);
    expect((await answer(cast)).json()).toEqual(defended.json());
    expect(t.actor("foe").data.hp).toMatchObject({ current: hp });
    expect((await t.confirm(current())).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(3);
    expect(t.actor("foe").data).toMatchObject({ hp: { current: hp - 4 }, spellSlots: { level1: { current: 1 } } });
    expect(t.actor("foe").data.rulesEngine).not.toHaveProperty("concentration");
    expect(dnd5eSrdShieldActive(t.actor("foe"), t.store.state.combats[0])).toBe(true);
    expect(t.store.state.rolls.filter(row => row.actorId === "hero")).toHaveLength(1);
  });

  it("can review and commit Graze on an original miss without exposing or rerolling the save", async () => {
    const t = await duel(1, 17);
    graze(t, 30);
    t.actor("foe").ownerUserId = gm;
    const options = { weaponMastery: { use: true } };
    const ready = await t.review(player, options);
    expect(ready.statusCode, ready.body.slice(0, 220)).toBe(200);
    expect(ready.json().rolls).toHaveLength(1);
    expect(ready.body).not.toMatch(/strike\.concentration|Concentration (?:held|ended)/);
    expect(ready.json().resolution.rolls).toHaveLength(1);
    const pending = await t.apply(player);
    expect(pending.statusCode, pending.body.slice(0, 190)).toBe(200);
    const action = t.store.state.combats[0]!.actions![0]!;
    expect(action.defense).toBeUndefined();
    expect((await t.confirm(action)).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 26 });
    expect(t.actor("foe").data.rulesEngine).toHaveProperty("concentration");
  });
  it("honors the defender’s choice of a granted Shield without spending a slot or charging it before confirmation", async () => {
    const t = await duel(7);
    shield(t);
    const foe = t.actor("foe");
    foe.ownerUserId = player;
    foe.data.resources = { backgroundMagicInitiate: { current: 1, max: 1, recovery: "long" } };
    t.store.state.items.find(row => row.id === "ward")!.data.freeCastResource = "backgroundMagicInitiate";
    const { current, pending, answer } = await incoming(t);
    expect(pending.defense?.shieldSlots).toEqual([1, "feature"]);
    const reply = await answer({ choice: "shield", slot: "feature" });
    expect(reply.statusCode, reply.body.slice(0, 200)).toBe(200);
    expect(foe.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
    expect(current().criticalOutcomes?.[0]?.outcome).toBe("miss");
    expect((await t.confirm(current())).statusCode).toBe(200);
    expect(t.actor("foe").data).toMatchObject({
      resources: { backgroundMagicInitiate: { current: 0 } }, spellSlots: { level1: { current: 2 } },
    });
    expect(dnd5eSrdShieldActive(t.actor("foe"), t.store.state.combats[0])).toBe(true);
  });

  it("lets a defender turn a hit into a miss, holds the slot until approval, and undoes both sides together", async () => {
    const t = await duel(7);
    shield(t);
    t.actor("foe").ownerUserId = player;
    const state = t.store.state;
    state.users.push({ ...state.users.find(row => row.id === player)!, id: observer, email: "bystander@example.test" });
    state.members.push({ ...state.members.find(row => row.userId === player)!, id: "mem_bystander", userId: observer });
    state.organizationMembers.push({ ...state.organizationMembers.find(row => row.userId === player)!, id: "orgmem_bystander", userId: observer });
    const before = structuredClone(t.actor("foe").data);
    const { current, pending, answer, view, url } = await incoming(t, { visibility: "gm_only" });
    expect(pending.defense).toMatchObject({ actorId: "foe", shieldSlots: [1] });
    expect(pending.defense?.summary).not.toContain("Shield cannot stop");
    expect((await view(gm)).defense).toEqual(pending.defense);
    const privateView = await view(player);
    expect(privateView.defense).toEqual(pending.defense);
    const spectator = await view(observer);
    expect(spectator.defense).toBeUndefined();
    for (const action of [privateView, spectator]) {
      expect(action).toMatchObject({ rolls: [], effects: [], actorUpdates: [] });
      expect(action.criticalOutcomes).toBeUndefined();
      expect(action.resolution).toBeUndefined();
      expect(JSON.stringify(action)).not.toMatch(/defenseBinding|defenseReceipt|naturalD20|fairness/);
    }
    const early = await t.post(url + "/confirm", {
      expectedUpdatedAt: pending.expectedCombatUpdatedAt, expectedActorUpdatedAt: pending.expectedActorUpdatedAt, expectedItemUpdatedAt: pending.expectedItemUpdatedAt,
    });
    expect(early.statusCode).toBe(409);
    expect((await answer(cast, observer)).statusCode).toBe(403);
    expect((await answer({ ...cast, expectedUserId: gm })).statusCode).toBe(403);
    expect((await answer({ ...cast, reduction: 999 })).statusCode).toBe(400);
    expect((await answer({ ...cast, slot: 3 })).statusCode).toBe(409);
    expect((await answer({ ...cast, slot: "feature" })).statusCode).toBe(409);
    const staged = await answer(cast);
    expect(staged.statusCode, staged.body.slice(0, 300)).toBe(200);
    expect((await answer(cast)).json()).toEqual(staged.json());
    expect((await answer({ choice: "pass" })).statusCode).toBe(409);
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect(t.actor("foe").data).toEqual(before);
    expect(current().rolls).toEqual(pending.rolls.slice(0, 1));
    expect(current().criticalOutcomes?.[0]?.outcome).toBe("miss");
    expect(current().continuationId).toBeUndefined();
    const confirmed = await t.confirm(current());
    expect(confirmed.statusCode, confirmed.body.slice(0, 300)).toBe(200);
    expect(t.actor("foe").data).toMatchObject({ hp: { current: 30 }, spellSlots: { level1: { current: 1 } } });
    expect(dnd5eSrdShieldActive(t.actor("foe"), t.store.state.combats[0])).toBe(true);
    expect(t.store.state.rolls.filter(row => row.actorId === "hero")).toHaveLength(1);
    const { mutationId, ...revisions } = confirmed.json().undo;
    const undone = await t.post(base + "/dnd/rules-mutations/" + mutationId + "/undo", revisions);
    expect(undone.statusCode, undone.body.slice(0, 250)).toBe(200);
    expect(t.actor("foe").data).toEqual(before);
    expect(t.actor("hero").data.rulesEngine).toBeUndefined();
  });

  it("labels a protected critical as a normal hit and honors older offers with the same costs", async () => {
    const t = await duel(20);
    shield(t);
    t.store.state.items.push(createTimestamped("itm", {
      campaignId, systemId, actorId: "foe", type: "item", name: "Adamantine Armor",
      data: { category: "armor", equipped: true, criticalHitsBecomeNormalHits: true },
    }) satisfies Item);
    const { pending, answer, current } = await incoming(t, {}, player);
    expect(pending.criticalOutcomes?.[0]?.criticalNegated).toBe(true);
    expect(pending.defense?.summary).toMatch(/^Hit .*Shield cannot stop this hit/);
    pending.defense!.summary = "Previous server wording";
    expect((await answer(cast, gm)).statusCode).toBe(200);
    expect(damage(current())).toBe(damage(pending));
  });

  it("keeps a monster's softened critical hit normal when the hero answers with Shield", async () => {
    const t = await duel(20);
    shield(t);
    // Nobody at the table plays the attacker.
    Object.assign(t.actor("hero"), { type: "monster", ownerUserId: gm });
    t.store.state.tokens.push({ ...t.store.state.tokens[0]!, id: "tok-hero", actorId: "hero", ownerUserIds: [] });
    t.actor("foe").type = "character";
    Object.assign(t.actor("foe").data, { hp: { current: 8, max: 30 } });
    t.store.state.combats[0]!.monsterPilot = { userId: gm, style: "fair", problem: "Paused" };
    const { pending, answer, current } = await incoming(t);
    expect(pending.criticalOutcomes?.[0]).toMatchObject({ naturalD20: 20, criticalNegated: true, finalCritical: false });
    const result = await answer(cast, gm);
    expect(result.statusCode, result.body.slice(0, 250)).toBe(200);
    expect(current().criticalOutcomes?.[0]).toMatchObject({ criticalNegated: true, finalCritical: false });
    expect(damage(current())).toBe(damage(pending));
  });

  it("retains an unavoidable critical with both original fair dice even after Shield", async () => {
    const t = await duel(20);
    shield(t);
    const { pending, current, answer, view, committed } = await incoming(t, {}, player);
    expect(pending.defense?.summary).toMatch(/^Critical hit .*Shield cannot stop this hit/);
    expect(committed.json().combatAction.defense).toBeUndefined();
    expect((await view(player)).defense).toBeUndefined();
    expect((await answer(cast)).statusCode).toBe(403);
    const result = await answer(cast, gm);
    expect(result.statusCode, result.body.slice(0, 200)).toBe(200);
    expect(current().criticalOutcomes).toEqual(pending.criticalOutcomes);
    expect(current().rolls).toEqual(pending.rolls);
    expect(damage(current())).toBe(damage(pending));
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect((await t.confirm(current())).statusCode).toBe(200);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - damage(pending) });
    expect(t.store.state.rolls.every(row => verifyDiceRollRecord(row).verified)).toBe(true);
  });

  it("halves incoming damage before resistance and reuses the one concentration saving throw", async () => {
    const t = await duel(15, 2);
    Object.assign(t.actor("foe"), { ownerUserId: player });
    Object.assign(t.actor("foe").data, { class: "Rogue", level: 5, resistances: ["slashing"],
      rulesEngine: { concentration: { rollId: "private-spell", sourceActorId: "foe", targetActorIds: [], startedAt: t.actor("foe").updatedAt } } });
    const { current, pending, answer } = await incoming(t);
    expect(pending.defense?.uncannyDodge).toBe(true);
    const result = await answer({ choice: "dodge" });
    expect(result.statusCode, result.body.slice(0, 250)).toBe(200);
    expect(damage(current())).toBe(Math.floor(pending.rolls[1]!.total / 4));
    expect(t.generated).toHaveBeenCalledTimes(3);
    expect((await t.confirm(current())).statusCode).toBe(200);
    expect(t.actor("foe").data.rulesEngine).toHaveProperty("reactions.fight");
    expect(t.actor("foe").data.rulesEngine).not.toHaveProperty("concentration");
    expect(t.store.state.rolls.filter(row => row.actorId === "hero")).toHaveLength(2);
  });

  it("rolls Deflect Attacks once, applies before vulnerability and keeps the die off public chat", async () => {
    const t = await duel(19);
    t.actor("foe").ownerUserId = player;
    Object.assign(t.actor("foe").data, { class: "Monk", level: 3, vulnerabilities: ["slashing"] });
    const { current, pending, answer } = await incoming(t);
    expect(pending.defense?.deflectFormula).toBe("1d10+3");
    const response = await answer({ choice: "deflect" });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    expect((await answer({ choice: "deflect" })).statusCode).toBe(200);
    const amount = current().defense!.reduction!;
    expect(amount).toBeGreaterThanOrEqual(4);
    expect(damage(current())).toBe(2 * Math.max(0, pending.rolls[1]!.total - amount));
    expect(t.generated).toHaveBeenCalledTimes(3);
    expect((await t.confirm(current())).statusCode).toBe(200);
    expect(t.store.state.rolls.filter(row => row.actorId === "hero")).toHaveLength(2);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - damage(current()) });
  });


  it("keeps the original rolls on a pass and spends nothing on rejection", async () => {
    const t = await duel(16);
    shield(t);
    const { current, pending, url, answer } = await incoming(t);
    expect((await answer({ choice: "pass" }, gm)).statusCode).toBe(200);
    expect(current().rolls).toEqual(pending.rolls);
    const response = await t.post(url + "/reject", { expectedUpdatedAt: current().expectedCombatUpdatedAt, reason: "Wrong target" });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    expect(t.actor("foe").data).toMatchObject({ hp: { current: 30 }, spellSlots: { level1: { current: 2 } } });
    expect(t.actor("foe").data.rulesEngine).toBeUndefined();
    expect(t.actor("hero").data.rulesEngine).toBeUndefined();
  });

  it("rejects stale answers, changed gear and decisions from an earlier seat", async () => {
    const t = await duel(12);
    t.actor("foe").ownerUserId = player;
    shield(t);
    const { current, answer, view } = await incoming(t);
    expect((await answer({ ...cast, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" })).statusCode).toBe(409);
    const item = t.store.state.items.find(row => row.id === "ward")!;
    const revision = item.updatedAt;
    item.updatedAt = "2030-01-01T00:00:00.000Z";
    expect((await answer(cast)).statusCode).toBe(409);
    item.updatedAt = revision;
    expect((await answer(cast)).statusCode).toBe(200);
    const seat = t.store.state.members.find(row => row.userId === player && row.campaignId === campaignId)!;
    seat.id += "-replacement";
    expect((await view(player)).defense).toBeUndefined();
    expect((await answer(cast)).statusCode).toBe(409);
    expect((await t.confirm(current())).statusCode).toBe(409);
    expect(t.actor("foe").data.spellSlots).toMatchObject({ level1: { current: 2 } });
  });

  it.each(["spent", "blinded", "elemental"])("skips a defense if %s", async (reason) => {
    const t = await duel(18);
    t.actor("foe").ownerUserId = player;
    Object.assign(t.actor("foe").data, { class: reason === "elemental" ? "Monk" : "Rogue", level: 6 });
    if (reason === "blinded") t.actor("foe").data.conditions = ["blinded"];
    if (reason === "spent") t.actor("foe").data.rulesEngine = { reactions: { fight: { actorId: "foe", rollId: "already" } } };
    if (reason === "elemental") t.store.state.items.find(row => row.id === "sword")!.data.damageType = "fire";
    expect((await t.review()).statusCode).toBe(200);
    const result = await t.apply();
    expect(result.statusCode, result.body.slice(0, 200)).toBe(200);
    expect(result.json().combatAction).toBeUndefined();
  });
});
