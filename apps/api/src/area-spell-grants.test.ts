import { tokenCenter, type Actor, type Item, type Token } from "@open-tabletop/core";
import { dnd5eSrdShieldActive } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { apply, gm, health, peer, player, roll, table, version } from "./fixtures/area-spells.js";

type Table = Awaited<ReturnType<typeof table>>;

function grant(actor: Actor, item: Item) {
  actor.data.resources = { backgroundMagicInitiate: { current: 1, max: 1, recovery: "long" } };
  Object.assign(item.data, {
    originFeatSpell: true, originFeat: "Magic Initiate", alwaysPrepared: true, spellcastingAbility: "intelligence",
    freeCastResource: "backgroundMagicInitiate", freeCastResourceLabel: "Magic Initiate",
  });
}

function missiles(t: Table, recipient: Token = t.guard.token) {
  const item = t.learn(t.caster, "magic-missile");
  grant(t.caster, item);
  return {
    ...t.aim("feature", item), point: tokenCenter(recipient),
    assignments: [{ tokenId: recipient.id, expectedUpdatedAt: recipient.updatedAt, count: 3 }],
  };
}

describe("casting from a feature on the map", () => {
  it("requires a current grant and an exact base-level allocation, then spends it once without touching slots", async () => {
    const t = await table();
    const aim = missiles(t);
    const slots = structuredClone(t.caster.data.spellSlots);
    const submit = (input: object) => t.post(player, { action: "aim", aim: input });
    expect((await submit(t.aim("feature"))).statusCode).toBe(400);
    expect((await submit({ ...aim, assignments: [{ ...aim.assignments[0], count: 4 }] })).statusCode).toBe(400);
    const cast = await t.start(player, aim);
    expect(cast.review).toMatchObject({ level: 1, formula: "1d4+1", targets: [{ strike: { count: 3 } }] });
    await t.success(gm, roll(cast));
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
    const command = apply(await t.pending());
    const receipt = await t.success(gm, command, "use-once");
    expect(await t.success(gm, command, "use-once")).toEqual(receipt);
    expect(receipt.result?.strikes).toMatchObject([{ count: 3, outcome: "hit" }]);
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 0 } });
    expect(t.caster.data.spellSlots).toEqual(slots);
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/Magic Initiate spent.*0 left/);
    const exhausted = await submit({ ...aim, expectedActorUpdatedAt: t.caster.updatedAt });
    expect(exhausted.statusCode, exhausted.body).toBe(400);
    expect(t.caster.data.spellSlots).toEqual(slots);
  });

  it.each([3, "pact"] as const)("does not use an available feature when the player selected %s", async slot => {
    const t = await table();
    const item = t.learn(t.caster, "burning-hands");
    grant(t.caster, item);
    Object.assign(t.caster.data, {
      classes: [{ className: "Wizard", level: 5 }, { className: "Warlock", level: 7 }], level: 12,
      pactSlots: { level4: { current: 1, max: 2, recovery: "short" } },
    });
    const cast = await t.start(player, t.aim(slot, item));
    expect(cast.review?.level).toBe(slot === "pact" ? 4 : 3);
    await t.success(gm, roll(cast, {}, true));
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: slot === "pact" ? 2 : 1 } });
    expect(t.caster.data.pactSlots).toMatchObject({ level4: { current: slot === "pact" ? 0 : 1 } });
  });

  it("rejects a withdrawn grant between review and confirmation without switching to a paid cast", async () => {
    const t = await table();
    const aim = missiles(t);
    await t.success(gm, roll(await t.start(player, aim)));
    const entry = await t.pending();
    const item = t.state.items.find(row => row.id === aim.spellItemId)!;
    delete item.data.freeCastResource;
    item.updatedAt = "2029-03-06T12:00:00.000Z";
    expect((await t.post(gm, apply(entry))).statusCode).toBe(409);
    expect(health(t.guard.actor)).toBe(40);
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
    expect(t.state.rolls).toHaveLength(0);
  });

  it("requires the minimum level for a lineage use even if the pool already exists", async () => {
    const t = await table();
    const ray = t.learn(t.caster, "ray-of-sickness");
    Object.assign(ray.data, { speciesSpell: true, speciesSpellResource: "lineage", minimumCharacterLevel: 3 });
    Object.assign(t.caster.data, { level: 2, resources: { lineage: { current: 1, max: 1, recovery: "long" } } });
    const aim = {
      ...t.aim("feature", ray), point: tokenCenter(t.guard.token),
      assignments: [{ tokenId: t.guard.token.id, expectedUpdatedAt: t.guard.token.updatedAt, count: 1 }],
    };
    expect((await t.post(player, { action: "aim", aim })).statusCode).toBe(400);
    t.caster.data.level = 3;
    const active = await t.start(player, aim);
    expect(active.review).toMatchObject({ level: 1, formula: "2d8" });
    await t.success(gm, roll(active, {}, true));
    expect(t.caster.data.resources).toMatchObject({ lineage: { current: 0 } });
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
  });

  it("binds two Ray of Sickness casts to their own attack abilities and charges through GM review", async () => {
    const t = await table();
    const feat = t.learn(t.caster, "ray-of-sickness");
    const legacy = t.learn(t.caster, "ray-of-sickness");
    grant(t.caster, feat);
    Object.assign(legacy.data, { speciesSpell: true, speciesSpellResource: "tieflingLegacyLevel3", minimumCharacterLevel: 3,
      spellcastingAbility: "charisma", alwaysPrepared: true });
    t.caster.data.resources = { backgroundMagicInitiate: { current: 1, max: 1 }, tieflingLegacyLevel3: { current: 1, max: 1 } };
    const slots = structuredClone(t.caster.data.spellSlots);
    const direct = (item: Item) => ({
      ...t.aim("feature", item), point: tokenCenter(t.guard.token),
      assignments: [{ tokenId: t.guard.token.id, expectedUpdatedAt: t.guard.token.updatedAt, count: 1 }],
    });
    const first = await t.start(player, direct(feat));
    expect(first.review?.targets[0]?.strike?.formula).toMatch(/\+7$/);
    await t.success(gm, roll(first, {}, true));
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 0 }, tieflingLegacyLevel3: { current: 1 } });
    const second = await t.start(player, direct(legacy));
    expect(second.review?.targets[0]?.strike?.formula).toMatch(/\+3$/);
    await t.success(gm, roll(second, {}, true));
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 0 }, tieflingLegacyLevel3: { current: 0 } });
    expect(t.caster.data.spellSlots).toEqual(slots);
  });

  it("preserves spell slots on a failed Counterspell save but spends the feature and Action", async () => {
    const t = await table();
    const watcher = t.actor("watcher", 150);
    t.learn(watcher.actor, "counterspell");
    const aim = missiles(t);
    t.initiative();
    const cast = await t.start(player, aim);
    const receipt = await t.success(gm, roll(cast, {
      counters: [{ actorId: watcher.actor.id, slot: 3, save: "failure" }], note: "Physical save",
    }, true));
    expect(receipt).toMatchObject({ status: "countered", result: { impacts: [] } });
    expect(health(t.guard.actor)).toBe(40);
    expect(t.caster.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 0 } });
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect(watcher.actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/interrupted.*Magic Initiate spent.*Action spent/);
  });

  it("lets the defender choose a free Shield against missiles without exposing the grant or allowing a GM substitution", async () => {
    const t = await table();
    const ward = t.actor("ward", 200, {}, peer);
    t.learn(ward.actor, "shield"); // A prepared class copy comes first.
    grant(ward.actor, t.learn(ward.actor, "shield"));
    const aim = missiles(t, ward.token);
    const tracker = t.initiative();
    await t.success(gm, roll(await t.start(player, aim), {}, true));
    await t.success(gm, { ...version(await t.pending()), action: "invite", reaction: "shield", actorIds: ["ward"] });
    const invitation = await t.pending(peer);
    expect(invitation.offers?.[0]?.slots).toEqual([3, 4, "feature"]);
    expect(JSON.stringify(invitation)).not.toMatch(/Magic Initiate|missile|caster/i);
    await t.success(peer, { ...version(invitation), action: "react", actorId: "ward", reaction: "shield", choice: "feature" });
    const answered = await t.pending();
    expect((await t.post(gm, roll(answered, { shields: [{ actorId: "ward", slot: 3 }] }))).statusCode).toBe(400);
    await t.success(gm, roll(answered, { shields: [{ actorId: "ward", slot: "feature" }] }));
    expect(ward.actor.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
    const applied = await t.success(gm, apply(await t.pending()));
    expect(applied.result?.strikes).toMatchObject([{ count: 3, outcome: "shielded" }]);
    expect(ward.actor.data.resources).toMatchObject({ backgroundMagicInitiate: { current: 0 } });
    expect(ward.actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect(dnd5eSrdShieldActive(ward.actor, tracker)).toBe(true);
  });
});
