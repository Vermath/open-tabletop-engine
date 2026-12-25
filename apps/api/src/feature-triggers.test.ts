import type { DndFeatureTrigger } from "@open-tabletop/api-contracts/dnd-mechanics";
import type { Actor, Item } from "@open-tabletop/api-contracts";
import { createTimestamped, type StoredTableRule, type StoredTableRules } from "@open-tabletop/core";
import { buildDndCustomContent } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { campaign, campaignId, gm, health, player } from "./fixtures/area-spells.js";
import { fight, headers } from "./fixtures/spell-fight.js";
import { recordRuleEvent } from "./table-rules.js";

type Fight = Awaited<ReturnType<typeof fight>>;
const fury = (actor: Actor) => (actor.data.resources as { fury: { current: number } }).fury.current;

/** Pin a feat with these triggers to the hero, the way a DM's grant does. */
function feat(target: Actor, name: string, triggers: DndFeatureTrigger[]) {
  const draft = buildDndCustomContent({
    id: "campaign-item:" + name.toLowerCase(), kind: "feat", name, summary: "From a book.", sourceName: "Test book", sourceVersion: "1", contentVersion: "1",
    license: { usage: "private_home_game", name: "Private" }, data: { description: "Text", category: "origin", benefits: [{ name, description: "Text", triggers }] },
  });
  if (!draft.ok) throw new Error(JSON.stringify(draft.errors));
  target.data.dnd5eHomebrew = [...(target.data.dnd5eHomebrew as unknown[] ?? []), draft.entry];
  target.data.feats = [...(target.data.feats as string[] ?? []), name];
  target.data.resources = { ...(target.data.resources as object), fury: { current: 0, max: 5, recovery: "none", label: "Fury" } };
}
const always = { limit: "none", predicates: [] } as const;

describe("triggers written into a character's own features", () => {
  it("builds fury and burns the target once per turn, and one undo takes everything back", async () => {
    const t: Fight = await fight();
    feat(t.caster, "Wildfire", [
      { event: "hit", program: { ...always, predicates: [], target: "source", steps: [{ kind: "resource", resource: "fury", delta: 2 }] } },
      { event: "hit", program: { target: "target", limit: "turn", predicates: [], steps: [{ kind: "damage", amount: "3", damageType: "force" }] } },
    ]);
    const first = await t.strike("ray-of-frost");
    expect(fury(t.caster)).toBe(2);
    const hurt = health(t.guard.actor);
    const board = t.state.tableRules[0]!;
    expect(board.rules).toEqual([]);
    expect(board.history.map((row) => [row.status, row.name])).toEqual([["ran", "Wildfire"], ["ran", "Wildfire"]]);
    const undone = await t.undo(first.undo!);
    expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
    expect(fury(t.caster)).toBe(0);
    expect(health(t.guard.actor)).toBeGreaterThan(hurt);
    expect(health(t.guard.actor)).toBe(40);
    // The undone attack gives its once-per-turn use back, so the one that replaces it burns as well.
    t.caster.data.actionEconomy = undefined;
    await t.strike("ray-of-frost");
    expect(t.state.tableRules[0]!.history.filter((row) => row.status === "ran" && row.changes?.some((line) => /force/i.test(line)))).toHaveLength(2);
  });

  it("keeps the action and its triggers when something else has changed since", async () => {
    const t = await fight();
    feat(t.caster, "Wildfire", [{ event: "hit", program: { ...always, predicates: [], target: "source", steps: [{ kind: "resource", resource: "fury", delta: 2 }] } }]);
    const first = await t.strike("ray-of-frost");
    t.guard.actor.updatedAt = new Date(Date.now() + 5000).toISOString();
    const caster = structuredClone(t.caster);
    expect((await t.undo(first.undo!)).statusCode).toBe(409);
    expect(t.state.actors.find((row) => row.id === t.caster.id)).toEqual(caster);
    expect(t.state.tableRules[0]!.history[0]!.reversal?.next).toBe("undo");
  });

  it("keeps every effect of one action together, however many it set off", () => {
    const board = createTimestamped("rules", { campaignId, paused: false, rules: [], pending: [], history: [], receipts: [] }) as StoredTableRules;
    const rule = { id: "feature:x", name: "Thorns", mode: "automatic", repeat: true, trigger: { kind: "game", event: "damaged" }, effects: {} } as unknown as StoredTableRule;
    const record = (mutationId?: string) => recordRuleEvent(board, rule, "Hit", "ran", "Feature",
      { reversal: { next: "undo", revision: "", actors: [], binding: { targetActorIds: [] }, ...(mutationId && { mutationId }) } });
    const undoable = (id: string) => board.history.filter((row) => row.reversal?.mutationId === id).length;
    for (let i = 0; i < 60; i++) record("blast");
    expect(undoable("blast")).toBe(60);
    for (let i = 0; i < 9; i++) record();
    expect(undoable("blast")).toBe(60);
    record();
    expect(undoable("blast")).toBe(0);
    expect(board.history).toHaveLength(40);
    expect(board.history.filter((row) => row.reversal)).toHaveLength(10);
  });

  it("answers damage taken, and acts at the start of the owner's turn", async () => {
    const t = await fight();
    feat(t.guard.actor, "Thorns", [
      { event: "damaged", received: true, program: { ...always, predicates: [], target: "target", steps: [{ kind: "damage", amount: "2", damageType: "piercing" }] } },
      { event: "damaged", received: true, program: { ...always, predicates: [], target: "source", steps: [{ kind: "resource", resource: "fury", delta: 1 }] } },
      { event: "turnStart", program: { ...always, predicates: [], target: "source", steps: [{ kind: "heal", amount: "1" }] } },
    ]);
    await t.strike("ray-of-frost", { natural: 15, total: 25, damage: 10 });
    expect([health(t.caster), fury(t.guard.actor)]).toEqual([38, 1]);
    const before = health(t.guard.actor);
    await t.advance();
    expect(health(t.guard.actor)).toBe(before + 1);
  });
});

describe("rules on a player's own sheet", () => {
  const patch = (t: Fight, item: Item, data: Item["data"], user = player, extra = {}) => t.app.inject({ method: "PATCH", url: "/api/v1/items/" + item.id, headers: headers(user),
    payload: { data, expectedUpdatedAt: item.updatedAt, ...extra } });

  it("only lets a DM change what a book ability does", async () => {
    const t = await fight();
    const strike: Item = createTimestamped("item", { systemId: t.caster.systemId, campaignId, actorId: t.caster.id, type: "spell", name: "Crusader Strike", data: {
      level: 0, customContentKind: "spell", homebrewAbility: "campaign-item:crusader:0", damageFormula: "1d8", damageType: "radiant", range: "touch", prepared: true, alwaysPrepared: true } });
    const plain: Item = createTimestamped("item", { systemId: t.caster.systemId, campaignId, actorId: t.caster.id, type: "item", name: "Rope", data: { notes: "" } });
    t.state.items.push(strike, plain);
    const reason = { manualOverrideReason: "I want more damage" };
    for (const change of [{ damageFormula: "9d8" }, { range: "300 ft" }, { boost: { armorClass: 5 } }, { save: { ability: "wisdom" } }, { resourceGain: { resource: "rage", amount: 9 } }]) {
      expect((await patch(t, strike, { ...strike.data, ...change })).statusCode).toBe(409);
      expect((await patch(t, strike, { ...strike.data, ...change }, player, reason)).statusCode).toBe(403);
    }
    for (const change of [{ customContentKind: "spell" }, { zone: { triggers: ["entry"] } }, { homebrewAbility: "x" }]) {
      expect((await patch(t, plain, { ...plain.data, ...change }, player, reason)).statusCode).toBe(403);
    }
    expect(strike.data.damageFormula).toBe("1d8");
    expect((await patch(t, strike, { ...strike.data, notes: "My favourite" })).statusCode).toBe(200);
    expect((await patch(t, strike, { ...strike.data, damageFormula: "2d8" }, gm, { manualOverrideReason: "Balance" })).statusCode).toBe(200);
    expect(strike.data.damageFormula).toBe("2d8");
  });

  it("refuses players and assistant GMs every way to add content", async () => {
    const t = await fight();
    const send = (url: string, payload: object, user = player) => t.app.inject({ method: "POST", url, headers: headers(user), payload });
    const body = { kind: "feat", name: "Mine", summary: "x", sourceName: "x", sourceVersion: "1", contentVersion: "1", license: { usage: "private_home_game", name: "Private" },
      data: { description: "x", category: "origin", benefits: [{ name: "x", description: "x" }] }, expectedUpdatedAt: t.state.campaigns[0]!.updatedAt };
    const grant = { entries: [{ itemId: "itm", updatedAt: "2026-01-01T00:00:00.000Z" }], target: { mode: "grant", actorId: t.caster.id }, expectedUpdatedAt: t.caster.updatedAt, reviewHash: "x" };
    const urls = [["/dnd/custom-content", body], ["/dnd/custom-content/characters/apply", grant],
["/items", { expectedUpdatedAt: t.state.campaigns[0]!.updatedAt, type: "spell", name: "Mine", actorId: t.caster.id, systemId: "dnd-5e-srd", data: { customContentKind: "spell" } }]] as const;
    const assistant = t.state.members.find((row) => row.userId === "counter-player")!;
    assistant.role = "assistant_gm";
    for (const [url, payload] of urls) { const r = await send(campaign + url, payload); expect([url, r.statusCode, r.body]).toEqual([url, 403, r.body]); }
    for (const user of [player, assistant.userId]) {
      const pdf = await t.app.inject({ method: "POST", url: campaign + "/content-imports/pdf/ai?expectedUpdatedAt=" + encodeURIComponent(t.state.campaigns[0]!.updatedAt), headers: { ...headers(user), "content-type": "application/pdf" }, payload: "%PDF-1.4" });
      expect(pdf.statusCode).toBe(403);
    }
    expect((await send(campaign + "/dnd/custom-content", body, assistant.userId)).statusCode).toBe(403);
    expect((await send(campaign + "/dnd/custom-content", body, gm)).statusCode).toBe(201);
  });
});
