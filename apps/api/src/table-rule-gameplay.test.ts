import { randomUUID } from "node:crypto";
import type { RuleProgram } from "@open-tabletop/api-contracts/table-rules";
import {
  createTimestamped, makeArchive, seedState, type Actor, type Combat, type Item,
  type TableRuleAction, type TableRuleDraft, type TableRules,
} from "@open-tabletop/core";
import { dnd5eSrdAbilityCheck, dnd5eSrdSpeed, type RulesResolutionEffectResult } from "@open-tabletop/system-sdk";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { archiveForExportScope, archiveWithRegeneratedIds } from "./archive-operations.js";
import { MemoryStateStore } from "./store.js";
import { gameCheckpoint } from "./table-rule-characters.js";
import { dispatchAreaImpact, dispatchRuleAction, reactionSpellEvents, dispatchResolvedAction } from "./table-rule-actions.js";

vi.mock("./fair-dice.js", async (load) => {
  const actual = await load<typeof import("./fair-dice.js")>();
  return { ...actual, rollFormulaWithFairness: (formula: string) => actual.rollFormulaWithFairness(formula, { serverSeed: "stable" }) };
});

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const base = "/api/v1/campaigns/" + campaignId;
const rules = base + "/table-rules";
const systemId = "dnd-5e-srd";
const frost: RuleProgram = {
  target: "target", limit: "turn", predicates: [{ kind: "defense", defense: "immunity", damageType: "cold", negate: true }],
  steps: [{ kind: "damage", amount: "1d6", damageType: "cold" }, { kind: "speed", delta: -10, until: "sourceStart" }],
};
const definition = (game = frost, patch?: Partial<TableRuleDraft>): TableRuleDraft => ({
  name: "Secret winter blade", mode: "automatic", repeat: true, trigger: { kind: "game", event: "weaponHit", actorId: "hero", itemId: "blade" },
  effects: { notice: "Private reminder", game }, ...patch,
});

function sheet(id: string, data: Actor["data"] = {}): Actor {
  return createTimestamped("act", { id, campaignId, systemId, name: "The " + id, type: "character", permissions: {}, ownerUserId: id === "hero" ? player : gm,
    data: { attributes: { strength: 16, constitution: 12, dexterity: 10 }, hp: { current: 36, max: 36 }, speed: 30, ...data } });
}

async function table() {
  const state = seedState();
  const hero = sheet("hero", { class: "Fighter", level: 5, classes: [{ className: "Fighter", level: 5, hitDie: "d10" }],
    resources: { focus: { current: 2, max: 2 }, actionSurge: { current: 1, max: 1 } } });
  const wolf = sheet("wolf");
  const ice = sheet("ice", { immunities: ["cold"] });
  const weapon: Item = createTimestamped("itm", { id: "blade", campaignId, systemId, actorId: hero.id, type: "item",
    name: "Winter blade", data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true } });
  const actors = [hero, wolf, ice];
  const combat: Combat = createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: 0,
    combatants: actors.map(({ id, name }, i) => ({ id: "turn-" + id, name, actorId: id, initiative: 15 - i, defeated: false, tokenId: "tok-" + id })) });
  state.actors.push(...actors);
  state.items.push(weapon);
  state.combats = [combat];
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  const post = (url: string, payload: object, user = gm, key: string = randomUUID(), method: "POST" | "PATCH" | "DELETE" = "POST") =>
    app.inject({ method, url, headers: { "x-user-id": user, "idempotency-key": key }, payload });
  const send = (input: TableRuleAction, user = gm) =>
    post(rules, { ...input, expectedUpdatedAt: store.state.tableRules[0]?.updatedAt ?? null, expectedUserId: user }, user);
  const act = async (input: TableRuleAction) => {
    const response = await send(input);
    expect(response.statusCode, response.body.slice(0, 160)).toBe(200);
    return response.json<TableRules>();
  };
  const arm = async (rule: TableRuleDraft) => {
    const row = (await act({ action: "create", rule })).rules[0]!;
    expect(row.preview.problem).toBeUndefined();
    return (await act({ action: "arm", id: row.id, previewKey: row.preview.key })).rules[0]!;
  };
  async function current() {
    const response = await app.inject({ method: "GET", url: rules, headers: { "x-user-id": gm } });
    expect(response.statusCode).toBe(200);
    return response.json<TableRules>();
  }
  function actor(id: string) { return store.state.actors.find((row) => row.id === id)!; }
  const advance = async (turnIndex: number, round: number) => {
    const response = await post("/api/v1/combats/fight", { turnIndex, round, expectedUpdatedAt: store.state.combats[0]!.updatedAt },
      gm, randomUUID(), "PATCH");
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
  };
  const prepareAttack = async (targetActorIds = ["ice", "wolf"], surge = false) => {
    const url = base + "/systems/" + systemId + "/actors/hero/roll";
    const key = randomUUID();
    const expectedUpdatedAt = actor("hero").updatedAt;
    const result = await post(url, { ...(surge ? { rollId: "feature-action-surge", consumeResources: true } : { rollId: "item-blade-attack", targetActorIds }), prepare: true, expectedUpdatedAt }, player, key);
    expect(result.statusCode, result.body.slice(0, 300)).toBe(200);
    const commit = randomUUID();
    return () => post(url, { preparedPreviewKey: key, expectedUpdatedAt }, player, commit);
  };
  return { app, actor, store, post, act, send, current, arm, advance, prepareAttack };
}

function useLegacyReceipts(store: MemoryStateStore) {
  for (const { reversal } of store.state.tableRules[0]!.history) {
    if (!reversal?.expected) continue;
    // Earlier servers included the participant timestamps in the revision itself.
    reversal.revision = gameCheckpoint(store, campaignId, reversal.binding,
      reversal.actors.map((row) => row.actorId), reversal.expected).revision;
    delete reversal.expected;
  }
}

describe("gameplay rules on the real mutation path", () => {
  it("binds healing only to actual HP gains and still counts damage absorbed by temporary HP", async () => {
    const { app, arm, current, store, actor } = await table();
    try {
      for (const event of ["healed", "damaged"] as const) {
        await arm(definition({ target: "targets", limit: "none", predicates: [],
          steps: [{ kind: "damage", damageType: "force", amount: "1" }] },
          { name: event, trigger: { kind: "game", event, actorId: "hero" } }));
      }
      const action = { label: "Remedy", kind: "action" as const, metadata: {} };
      const emit = (effects: RulesResolutionEffectResult[]) =>
        dispatchResolvedAction({ store, broadcast: vi.fn() }, {
          eventId: randomUUID(), source: actor("hero"), targetActorIds: effects.map(row => row.targetActorId),
          resolution: { action, rollId: "remedy", effects },
        });
      const full = { type: "healing" as const, targetActorId: "wolf", targetActorName: "The wolf",
        pool: "hp", before: 36, after: 36, amount: 5 };
      const temporary = { ...full, targetActorId: "ice", targetActorName: "The ice", pool: "temporaryHitPoints", before: 0, after: 5 };
      emit([full, temporary]);
      expect((await current()).history).toEqual([]);
      emit([{ ...full, before: 34 }, temporary]);
      expect((await current()).history.map(row => row.name)).toEqual(["healed"]);
      expect(actor("wolf").data.hp).toMatchObject({ current: 35 });
      expect(actor("ice").data.hp).toMatchObject({ current: 36 });
      emit([{ ...full, type: "damage", targetActorId: "ice", targetActorName: "The ice" }]);
      expect((await current()).history.map(row => row.name)).toEqual(["damaged", "healed"]);
      expect(actor("ice").data.hp).toMatchObject({ current: 35 });
    } finally { await app.close(); }
  });

  it("dispatches a single cast, damage on actual losses only, and no second cast for an ongoing zone", async () => {
    const { app, arm, current, store, actor } = await table();
    try {
      for (const event of ["spellCast", "damaged", "actionUsed"] as const) {
        await arm(definition({ target: "targets", limit: "none", predicates: [],
          steps: [{ kind: "damage", damageType: "force", amount: event === "damaged" ? "5" : "1" }] },
          { name: event, trigger: { kind: "game", event, actorId: "hero" } }));
      }
      const runtime = { store, broadcast: vi.fn() };
      const impact = { campaignId, eventId: "spell", sourceActorId: "hero", label: "Moonbeam",
        impacts: [{ actorId: "ice", damage: 0 }, { actorId: "wolf", damage: 14 }] };
      dispatchAreaImpact(runtime, { ...impact, cast: true });
      expect((await current()).history).toHaveLength(3);
      expect(actor("wolf").data.hp).toMatchObject({ current: 29 });
      expect(actor("ice").data.hp).toMatchObject({ current: 34 });
      dispatchAreaImpact(runtime, { ...impact, eventId: "pulse" });
      expect((await current()).history).toHaveLength(4);
      expect(actor("wolf").data.hp).toMatchObject({ current: 24 });
      expect(actor("ice").data.hp).toMatchObject({ current: 34 });
    } finally { await app.close(); }
  });

  it("binds all directed casts once per target and distinguishes misses from separate rays and immunities", async () => {
    const { app, arm, current, store, actor } = await table();
    try {
      for (const event of ["hit", "criticalHit", "attackMiss", "weaponHit", "damaged", "spellCast"] as const) {
        await arm(definition({ target: "targets", limit: "none", predicates: [],
          steps: [{ kind: "damage", damageType: "force", amount: "1" }] },
          { name: event, trigger: { kind: "game", event, actorId: "hero" } }));
      }
      dispatchAreaImpact({ store, broadcast: vi.fn() }, { campaignId, eventId: "rays", sourceActorId: "hero", cast: true, label: "Scorching Ray",
        strikes: [{ actorId: "ice", outcome: "miss" }, { actorId: "ice", outcome: "immune" }, { actorId: "hero", outcome: "skipped" },
          { actorId: "wolf", outcome: "hit" }, { actorId: "wolf", outcome: "critical-hit" }, { actorId: "wolf", outcome: "shielded" }],
        impacts: [{ actorId: "wolf", damage: 4 }, { actorId: "wolf", damage: 10 }] });
      expect((await current()).history).toHaveLength(5);
      expect(actor("wolf").data.hp).toMatchObject({ current: 31 });
      expect(actor("ice").data.hp).toMatchObject({ current: 34 });
      expect(actor("hero").data.hp).toMatchObject({ current: 36 });
    } finally { await app.close(); }
  });

  it("applies reaction spell rules to the defender or countered caster exactly once per cast", async () => {
    const { app, arm, current, store, actor } = await table();
    try {
      for (const event of ["spellCast", "actionUsed"] as const) {
        await arm(definition({ target: "targets", limit: "none", predicates: [],
          steps: [{ kind: "damage", damageType: "force", amount: "1" }] },
          { name: event, trigger: { kind: "game", event, actorId: "hero" } }));
      }
      const runtime = { store, broadcast: vi.fn() };
      dispatchRuleAction(runtime, ...reactionSpellEvents(campaignId, "attack", "hero", "hero", "Shield", "spell-ward-effect"));
      dispatchRuleAction(runtime, ...reactionSpellEvents(campaignId, "spell", "hero", "ice", "Counterspell", "spell-counter-effect"));
      expect((await current()).history).toHaveLength(4);
      expect(actor("hero").data.hp).toMatchObject({ current: 34 });
      expect(actor("ice").data.hp).toMatchObject({ current: 34 });
    } finally { await app.close(); }
  });

  it("refuses unsupported SRD modifiers before authorizing any costs or consequences", async () => {
    const { app, act, send, actor } = await table();
    try {
      for (const game of [
        { ...frost, steps: [{ kind: "condition" as const, condition: "unconscious", until: "targetEnd" as const }] },
        { ...frost, steps: [{ kind: "damage" as const, damageType: "frost", amount: "2" }] },
        { ...frost, predicates: [{ kind: "defense" as const, defense: "immunity" as const, damageType: "ice", negate: true }] },
      ]) {
        const row = (await act({ action: "create", rule: definition(game) })).rules[0]!;
        expect(row.preview.problem).toContain("Choose a");
        expect((await send({ action: "arm", id: row.id, previewKey: row.preview.key })).statusCode).toBe(409);
      }
      expect(actor("hero").data.resources).toMatchObject({ focus: { current: 2 } });
    } finally { await app.close(); }
  });

  it("uses plain hit points and resource pools for a custom game without requiring D&D fields", async () => {
    const { app, arm, act, actor } = await table();
    try {
      const hero = actor("hero");
      hero.systemId = "custom-space";
      hero.data = { hp: { current: 3, max: 10 }, resources: { shield: { current: 1, max: 3, label: "Shield" } } };
      const repair = await arm(definition({
        target: "actor", actorId: "hero", limit: "none",
        predicates: [{ kind: "hp", atMostPercent: 50 }, { kind: "resource", resource: "shield", atLeast: 1 }],
        steps: [{ kind: "resource", resource: "shield", delta: -1 }, { kind: "heal", amount: "9" },
          { kind: "damage", amount: "2", damageType: "plasma" }],
      }, { name: "Repair drone", trigger: { kind: "manual" }, mode: "review" }));
      const first = await act({ action: "run", id: repair.id, previewKey: repair.preview.key });
      expect(actor("hero").data).toEqual({ hp: { current: 8, max: 10 },
        resources: { shield: { current: 0, max: 3, label: "Shield" } } });
      await act({ action: "undo", eventId: first.history[0]!.id });
      expect(actor("hero").data.hp).toMatchObject({ current: 3 });
    } finally { await app.close(); }
  });

  it("runs Frostbite on an actual committed hit, supports exact undo / replay, expires on the source's turn and protects GM data", async () => {
    const { app, current, store, prepareAttack, actor, arm, act, send, advance } = await table();
    try {
      const rule = await arm(definition());
      expect(rule.preview.mechanics?.join(" ")).toContain("Speed -10 ft");
      expect(rule.preview.shared).toEqual([]);
      const attack = await prepareAttack();
      expect((await current()).history).toEqual([]);
      const committed = await attack();
      expect(committed.statusCode, committed.body.slice(0, 300)).toBe(200);
      expect(committed.body).not.toContain("Secret winter blade");
      const history = (await current()).history;
      expect(history).toHaveLength(1);
      const entry = history[0]!;
      expect(entry).toMatchObject({ status: "ran", reversal: { next: "undo" }, rolls: [{ formula: "1d6" }] });
      expect(entry.rolls![0]!.faces).toEqual([entry.rolls![0]!.total]);
      const damage = entry.rolls![0]!.total;
      expect(actor("ice").data.hp).toMatchObject({ current: 36 });
      expect(actor("wolf").data.hp).toMatchObject({ current: 36 - damage });
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(20);
      expect(JSON.stringify(actor("wolf").data)).not.toContain(rule.id);
      expect(JSON.stringify(entry)).not.toContain("rulesEngine");
      expect((await attack()).headers["idempotency-replayed"]).toBe("true");
      expect((await current()).history).toHaveLength(1);
      expect((await send({ action: "undo", eventId: entry.id }, player)).statusCode).toBe(403);
      const undo = await act({ action: "undo", eventId: entry.id });
      expect(undo.history[0]!.reversal).toEqual({ next: "replay" });
      expect(actor("wolf").data.hp).toMatchObject({ current: 36 });
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(30);
      const replay = await act({ action: "replay", eventId: entry.id });
      expect(replay.history[0]!.rolls).toEqual(entry.rolls);
      expect(actor("wolf").data.hp).toMatchObject({ current: 36 - damage });
      const surge = await prepareAttack([], true);
      const extra = await surge();
      expect(extra.statusCode, extra.body.slice(0, 240)).toBe(200);
      const again = await prepareAttack(["wolf"]);
      const second = await again();
      expect(second.statusCode, second.body.slice(0, 300)).toBe(200);
      expect((await current()).history).toHaveLength(1);
      expect(actor("wolf").data.hp).toMatchObject({ current: 36 - damage });
      expect((await send({ action: "undo", eventId: entry.id })).statusCode).toBe(409);
      await act({ action: "pause", paused: true });
      await advance(1, 1);
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(20);
      await advance(0, 2);
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(30);
      expect(store.state.chat.every((message) => !message.body.includes("Private reminder"))).toBe(true);
    } finally { await app.close(); }
  });

  it.each(["current", "legacy"])("undoes overlapping %s effects before restoring the parent action, without reusing stale versions", async (format) => {
    const { app, arm, current, actor, prepareAttack, post, send, act, store } = await table();
    try {
      const spending = { ...frost, cost: { kind: "resource" as const, resource: "focus", amount: 1 } };
      await arm(definition(spending));
      await arm(definition(spending, { name: "Second rider" }));
      const commit = await prepareAttack();
      const response = await commit();
      expect(response.statusCode).toBe(200);
      const { mutationId, ...descriptor } = response.json().undo;
      const undoBase = () => post(base + "/dnd/rules-mutations/" + mutationId + "/undo", descriptor);
      expect(actor("hero").data.resources).toMatchObject({ focus: { current: 0 } });
      if (format === "legacy") useLegacyReceipts(store);
      const [latest, earlier] = (await current()).history;
      expect(latest?.status).toBe("ran");
      expect(earlier?.reversal?.problem).toBeTruthy();
      expect((await send({ action: "undo", eventId: earlier!.id })).statusCode).toBe(409);
      expect((await undoBase()).statusCode).toBe(409);
      const undoBoth = async () => {
        await act({ action: "undo", eventId: latest!.id });
        expect(actor("hero").data.resources).toMatchObject({ focus: { current: 1 } });
        expect((await undoBase()).statusCode).toBe(409);
        await act({ action: "undo", eventId: earlier!.id });
        expect(actor("hero").data.resources).toMatchObject({ focus: { current: 2 } });
        expect(actor("wolf").data.hp).toMatchObject({ current: 36 });
      };
      await undoBoth();
      await act({ action: "replay", eventId: earlier!.id });
      await act({ action: "replay", eventId: latest!.id });
      expect(actor("hero").data.resources).toMatchObject({ focus: { current: 0 } });
      await undoBoth();
      const undone = await undoBase();
      expect(undone.statusCode, undone.body.slice(0, 180)).toBe(200);
      expect(undone.body).not.toContain("tableEffects");
      expect((await send({ action: "replay", eventId: earlier!.id })).statusCode).toBe(409);
    } finally { await app.close(); }
  });

  it.each(["restore", "external edit", "legacy undo", "legacy replay", "legacy stale"])("tracks alternating target, source and target receipts across inverses · %s", async mode => {
    const { app, arm, current, actor, prepareAttack, post, send, act, store } = await table();
    try {
      const chill = (amount: string) => definition({
        ...frost, limit: "none", steps: [{ kind: "damage", damageType: "cold", amount }],
      }, { name: "Chill " + amount });
      // New rules run first. Each receipt depends on both sheets but changes only one.
      await arm(chill("1"));
      await arm(definition({ target: "source", limit: "none", predicates: [],
        steps: [{ kind: "resource", resource: "focus", delta: -1 }] }, { name: "Spend focus" }));
      await arm(chill("2"));
      const commit = await prepareAttack();
      const response = await commit();
      expect(response.statusCode).toBe(200);
      const { mutationId, ...descriptor } = response.json().undo;
      const undoBase = () => post(base + "/dnd/rules-mutations/" + mutationId + "/undo", descriptor);
      const { history } = await current();
      expect(history.map(event => event.name)).toEqual(["Chill 1", "Spend focus", "Chill 2"]);
      const check = (hp: number, focus: number) => {
        expect(actor("wolf").data.hp).toMatchObject({ current: hp });
        expect(actor("hero").data.resources).toMatchObject({ focus: { current: focus } });
      };
      const step = (index: number, action: "undo" | "replay") => act({ action, eventId: history[index]!.id });
      check(33, 1);
      if (mode === "legacy stale") {
        const older = store.state.tableRules[0]!.history[2]!.reversal!;
        const source = older.expected!.actors.find((row) => row.actorId === "hero")!;
        source.updatedAt = "2000-01-01T00:00:00.000Z";
      }
      if (mode === "legacy undo" || mode === "legacy stale") useLegacyReceipts(store);
      await step(0, "undo");
      check(34, 1);
      await step(1, "undo");
      check(34, 2);
      if (mode === "external edit") {
        const edit = await post("/api/v1/actors/hero", { expectedUpdatedAt: actor("hero").updatedAt, name: "Aster" }, gm, randomUUID(), "PATCH");
        expect(edit.statusCode, edit.body.slice(0, 160)).toBe(200);
      }
      if (mode === "external edit" || mode === "legacy stale") {
        expect((await send({ action: "undo", eventId: history[2]!.id })).statusCode).toBe(409);
        expect((await undoBase()).statusCode).toBe(409);
        check(34, 2);
        return;
      }
      await step(2, "undo");
      check(36, 2);
      if (mode === "legacy replay") useLegacyReceipts(store);
      for (const index of [2, 1, 0]) await step(index, "replay");
      check(33, 1);
      expect((await undoBase()).statusCode).toBe(409);
      for (const index of [0, 1, 2]) await step(index, "undo");
      check(36, 2);
      expect((await undoBase()).statusCode).toBe(200);
      expect((await send({ action: "replay", eventId: history[2]!.id })).statusCode).toBe(409);
    } finally { await app.close(); }
  });

  it("rejects an unrelated edit even after a linked effect has been reversed", async () => {
    const { app, arm, current, actor, prepareAttack, post, act } = await table();
    try {
      await arm(definition({ ...frost, cost: { kind: "resource", resource: "focus", amount: 1 } }));
      const commit = await prepareAttack();
      const { mutationId, ...descriptor } = (await commit()).json().undo;
      await act({ action: "undo", eventId: (await current()).history[0]!.id });
      actor("hero").updatedAt = "2035-03-03T21:00:00.000Z";
      expect((await post(base + "/dnd/rules-mutations/" + mutationId + "/undo", descriptor)).statusCode).toBe(409);
    } finally { await app.close(); }
  });

  it.each(["weaponHit", "actionUsed"] as const)("waits for automatic %s effects before binding the GM review", async (event) => {
    const { app, current, actor, arm, prepareAttack, act } = await table();
    try {
      const chill = (amount: string): RuleProgram => ({
        ...frost, limit: "none", steps: [{ kind: "damage", damageType: "cold", amount }],
      });
      // A review created last would be visited first for the same event.
      await arm(definition(chill("2"), { name: "Automatic", trigger: { kind: "game", event, actorId: "hero" } }));
      await arm(definition(chill("1"), { name: "Ask the GM", mode: "review" }));
      const commit = await prepareAttack();
      expect((await commit()).statusCode).toBe(200);
      const { history, pending } = await current();
      expect(history.map((row) => row.name)).toEqual(["Automatic"]);
      expect(actor("wolf").data.hp).toMatchObject({ current: 34 });
      expect(pending).toHaveLength(1);
      expect(pending[0]!.recipients).toEqual(["The wolf"]);
      await act({ action: "approve", promptId: pending[0]!.id });
      expect(actor("wolf").data.hp).toMatchObject({ current: 33 });
      expect((await current()).pending).toHaveLength(0);
    } finally { await app.close(); }
  });

  it("binds a Shield decision after the attack it stopped, without rebasing on a later action", async () => {
    const { app, current, actor, arm, store, act, send } = await table();
    try {
      const spell = definition({
        target: "source", limit: "none", predicates: [], steps: [{ kind: "resource", resource: "focus", delta: -1 }],
      }, { name: "Pay for Shield", mode: "review", trigger: { kind: "game", event: "spellCast", actorId: "hero" } });
      await arm(spell);
      await arm(definition({
        target: "target", limit: "none", predicates: [], steps: [{ kind: "damage", damageType: "cold", amount: "1" }],
      }, { name: "Chill on miss", trigger: { kind: "game", event: "attackMiss", actorId: "wolf" } }));
      const runtime = { store, broadcast: vi.fn() };
      const missed = (id: string, shield: boolean) => dispatchAreaImpact(runtime, {
        campaignId, sourceActorId: "wolf", eventId: id, label: "Scorching Ray", impacts: [],
        strikes: [{ actorId: "hero", outcome: "miss" }], cast: true,
      }, shield ? reactionSpellEvents(campaignId, id, "hero", "hero", "Shield", "spell-ward-effect") : []);
      missed("first", true);
      expect(actor("hero").data.hp).toMatchObject({ current: 35 });
      await act({ action: "approve", promptId: (await current()).pending[0]!.id });
      expect(actor("hero").data.resources).toMatchObject({ focus: { current: 1 } });
      missed("second", true);
      const prompt = (await current()).pending[0]!;
      missed("third", false);
      expect((await send({ action: "approve", promptId: prompt.id })).statusCode).toBe(409);
      expect(actor("hero").data.resources).toMatchObject({ focus: { current: 1 } });
    } finally { await app.close(); }
  });

  it("checks current recipient state before approval and keeps rolls out of stale, skipped and immune triggers", async () => {
    const { app, current, actor, arm, advance, send, act } = await table();
    try {
      await arm(definition(frost, { mode: "review", trigger: { kind: "game", event: "turnStart" } }));
      await advance(1, 1);
      const pending = (await current()).pending[0]!;
      expect(pending).toMatchObject({ recipients: ["The wolf"] });
      expect(pending).not.toHaveProperty("binding");
      actor("wolf").updatedAt = "2035-03-03T21:00:00.000Z";
      expect((await send({ action: "approve", promptId: pending.id })).statusCode).toBe(409);
      await act({ action: "dismiss", promptId: pending.id });
      await advance(2, 1);
      expect((await current()).pending).toHaveLength(0);
      expect(actor("ice").data.hp).toMatchObject({ current: 36 });
      await advance(0, 2);
      const second = (await current()).pending[0]!;
      expect(second.recipients).toEqual(["The hero"]);
      const approved = await act({ action: "approve", promptId: second.id });
      expect(approved.history[0]!.status).toBe("ran");
      expect(dnd5eSrdSpeed(actor("hero")).value).toBe(20);
    } finally { await app.close(); }
  });

  it("blocks the whole batch, including narration, when a late resource spend fails", async () => {
    const { app, actor, current, store, arm, advance } = await table();
    try {
      const game: RuleProgram = { ...frost, target: "actor", actorId: "wolf", cost: { kind: "reaction" },
        steps: [...frost.steps, { kind: "resource", resource: "absent", delta: -1 }] };
      await arm(definition(game, { trigger: { kind: "game", event: "turnStart", actorId: "hero" },
        effects: { game, narration: "Would be public" } }));
      await advance(0, 2);
      const board = await current();
      expect(board.history[0]).toMatchObject({ status: "blocked", detail: expect.stringContaining("existing resource") });
      expect(board.rules[0]!.armed).toBe(false);
      expect(actor("hero").data).not.toHaveProperty("rulesEngine.reactions.fight");
      expect(actor("wolf").data.hp).toMatchObject({ current: 36 });
      expect(store.state.chat.every((message) => message.body !== "Would be public")).toBe(true);
    } finally { await app.close(); }
  });

  it("applies a real reaction and a temporary check modifier, then clears both independently of the rule", async () => {
    const { app, actor, arm, current, advance, act } = await table();
    try {
      const rule = await arm(definition({ ...frost, cost: { kind: "reaction" }, predicates: [], steps: [
        { kind: "advantage", roll: "check", until: "targetEnd" }, { kind: "condition", condition: "prone", until: "targetEnd" },
      ] }, { trigger: { kind: "game", event: "turnStart", actorId: "wolf" } }));
      await advance(1, 1);
      expect((await current()).history[0]!.status).toBe("ran");
      expect(actor("wolf").data.rulesEngine).toHaveProperty("reactions.fight");
      expect(dnd5eSrdAbilityCheck(actor("wolf"), "strength").formula).toMatch(/^2d20kh1/);
      expect(actor("wolf").data.conditions).toMatchObject([{ id: "prone" }]);
      await act({ action: "delete", id: rule.id });
      await advance(2, 1);
      expect(dnd5eSrdAbilityCheck(actor("wolf"), "strength").formula).toMatch(/^1d20/);
      expect(actor("wolf").data.conditions).toEqual([]);
      await advance(1, 2);
      expect(actor("wolf").data.rulesEngine).not.toHaveProperty("reactions.fight");
    } finally { await app.close(); }
  });

  it("keeps linked sheets and the same expiration in copies without making modifiers permanent on selected exports", async () => {
    const { app, store, arm, prepareAttack, actor } = await table();
    try {
      await arm(definition({ ...frost, target: "actor", actorId: "wolf" }, {
        trigger: { kind: "game", event: "weaponHit", actorId: "hero", rollId: "item-blade-attack" },
      }));
      const commit = await prepareAttack();
      expect((await commit()).statusCode).toBe(200);
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(20);
      const archive = makeArchive(store.state, campaignId);
      const select = archiveForExportScope(archive, {
        scope: "selected_collections", collections: ["tableRules"], version: "0.2.0", redaction: "portable",
      });
      if (!select.ok) throw new Error(select.error);
      expect(select.archive.data.actors.map((actor) => actor.id).sort()).toEqual(["hero", "wolf"]);
      expect(select.archive.data.items.map((item) => item.id)).toEqual(["blade"]);
      expect(dnd5eSrdSpeed(select.archive.data.actors.find((row) => row.id === "wolf")!).value).toBe(30);
      expect(dnd5eSrdSpeed(actor("wolf")).value).toBe(20);
      const copy = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo" });
      const blade = copy.data.items.find((row) => row.name === "Winter blade")!;
      expect(copy.data.tableRules[0]!.rules[0]?.trigger).toMatchObject({ rollId: "item-" + blade.id + "-attack" });
      const wolf = copy.data.actors.find((row) => row.name === "The wolf")!;
      const fight = copy.data.combats.find((row) => row.active)!;
      expect(dnd5eSrdSpeed(wolf).value).toBe(20);
      expect(wolf.data.rulesEngine).toMatchObject({ activeEffects: [{ ruleExpiry: { combatId: fight.id } }] });
      const copyStore = new MemoryStateStore(copy.data);
      const { expireRuleModifiers } = await import("./table-rule-modifiers.js");
      const end = (index: number, round: number, previous: number) => {
        const before = { round: fight.round, actorId: fight.combatants[previous]!.actorId };
        Object.assign(fight, { turnIndex: index, round });
        expireRuleModifiers({ store: copyStore, broadcast: () => {} }, fight, before);
      };
      end(1, 1, 0);
      expect(dnd5eSrdSpeed(wolf).value).toBe(20);
      end(0, 2, 1);
      expect(dnd5eSrdSpeed(wolf).value).toBe(30);
    } finally { await app.close(); }
  });

  it("rejects unsafe effect shapes and keeps archives inert and remappable", async () => {
    const { app, store, send, arm } = await table();
    try {
      for (const game of [
        { ...frost, steps: [{ kind: "damage", amount: "@hp.current", damageType: "fire" }] },
        { ...frost, target: "actor", actorId: "" },
        { ...frost, cost: { kind: "resource", resource: "focus", amount: -1 } },
        { ...frost, steps: [{ kind: "script", value: "act" }] },
      ]) expect((await send({ action: "create", rule: definition(game as RuleProgram) })).statusCode).toBe(400);
      await arm(definition({ ...frost, target: "actor", actorId: "wolf" }));
      const archive = makeArchive(store.state, campaignId);
      const moved = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo" });
      const row = moved.data.tableRules[0]!;
      expect(row).toMatchObject({ history: [], paused: true });
      expect(row.rules[0]).not.toHaveProperty("authorization");
      const hero = moved.data.actors.find((actor) => actor.name === "The hero")!;
      expect(row.rules[0]!.trigger).toMatchObject({ actorId: hero.id, itemId: moved.data.items.find((item) => item.name === "Winter blade")!.id });
      expect(row.rules[0]!.effects.game?.actorId).toBe(moved.data.actors.find((actor) => actor.name === "The wolf")!.id);
    } finally { await app.close(); }
  });
});
