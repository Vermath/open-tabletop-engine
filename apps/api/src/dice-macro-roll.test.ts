import { randomUUID } from "node:crypto";
import type { DiceMacro, DiceMacroReview } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const path = "/api/v1/campaigns/" + campaignId;
const headers = (user: string, key: string = randomUUID()) => ({ "x-user-id": user, "idempotency-key": key });

async function harness() {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const actor = store.state.actors.find((item) => item.id === "act_valen")!;
  const create = async (name: string, formula: string, visibility: DiceMacro["visibility"] = "public") => {
    const response = await app.inject({ method: "POST", url: path + "/dice-macros", headers: headers(gm), payload: { name, formula, visibility } });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<DiceMacro>();
  };
  const roll = (userId: string, formula: string, macro?: DiceMacroReview, overrides?: object, key?: string) =>
    app.inject({ method: "POST", url: "/api/v1/dice/roll", headers: headers(userId, key),
      payload: { campaignId, expectedUserId: userId, formula, visibility: macro?.visibility ?? "public", macro, ...overrides } });
  return { store, app, actor, create, roll };
}

describe("reviewed table macro rolls", () => {
  it("rechecks variable dice against the current sheet and bounded answers before drawing a seed", async () => {
    const { app, store, actor, create, roll } = await harness();
    try {
      const saved = await create("Keep watch", "{@attributes.strength}d10>={@ask.goal}+{@ask.more}dF");
      const review = (goal = 8, more = 3): DiceMacroReview => ({
        macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt, actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt,
        visibility: "public", inputs: [{ name: "goal", value: goal }, { name: "more", value: more }],
      });
      const before = store.state.rolls.length;
      const formula = "2d10>=8+3dF";
      for (const bad of [review(0), review(11), review(8, 0), review(8, 1001)]) {
        expect((await roll(player, formula, bad)).statusCode).toBe(400);
      }
      expect((await roll(player, "3d10>=8+3dF", review())).statusCode).toBe(409);
      expect((await roll(player, formula, review(7))).statusCode).toBe(409);
      expect((await roll(player, formula, { ...review(), expectedActorUpdatedAt: "2025-01-01T00:00:00.000Z" })).statusCode).toBe(409);
      expect(store.state.rolls).toHaveLength(before);
      const key = randomUUID();
      const submit = () => roll(player, formula, review(), {}, key);
      const response = await submit();
      expect(response.statusCode, response.body).toBe(200);
      expect((await submit()).json()).toEqual(response.json());
      expect(store.state.rolls).toHaveLength(before + 1);
      const record = store.state.rolls.at(-1)!;
      expect(record.terms[0]).toMatchObject({ count: 2, sides: 10, success: { comparison: "atLeast", target: 8 } });
      expect(record.terms[1]).toMatchObject({ count: 3, fate: true });
      expect(JSON.stringify(record)).not.toMatch(/@|act_valen|goal|more|strength/);
      const replay = await app.inject({ method: "GET", url: path + "/rolls/" + record.id + "/verify", headers: headers(player) });
      expect(replay.json()).toMatchObject({ verified: true, recomputed: { total: record.total } });
      actor.ownerUserId = gm;
      expect((await roll(player, formula, review())).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("resolves pool macros and signed inline rolls with one verifiable record per attempt", async () => {
    const { app, store, create, roll } = await harness();
    try {
      const saved = await create("Count lanterns", "6d10>=8+@ask.bonus");
      const review: DiceMacroReview = {
        macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt, visibility: "public", inputs: [{ name: "bonus", value: 1 }],
      };
      const before = store.state.rolls.length;
      const key = randomUUID();
      const formula = "6d10>=8+1";
      const submit = () => roll(player, formula, review, {}, key);
      const response = await submit();
      expect(response.statusCode, response.body).toBe(200);
      const pool = store.state.rolls.at(-1)!;
      expect(pool.terms[0]?.success).toEqual({ comparison: "atLeast", target: 8 });
      expect(pool.total).toBe(1 + pool.terms[0]!.kept!.filter((face) => face >= 8).length);
      expect((await submit()).json()).toEqual(response.json());
      expect((await roll(player, "6d10>=7+1", review)).statusCode).toBe(409);
      expect((await roll(player, "6d10>8")).statusCode).toBe(400);
      const inline = await app.inject({ method: "POST", url: "/api/v1/chat/messages", headers: headers(gm),
        payload: { campaignId, inlineRoll: true, body: "My fate [[4dF+2]]" } });
      expect(inline.statusCode, inline.body).toBe(200);
      const fate = store.state.rolls.at(-1)!;
      expect(fate.terms[0]).toMatchObject({ fate: true, count: 4, sides: 3 });
      expect(fate.terms[0]?.kept?.every((face) => [-1, 0, 1].includes(face))).toBe(true);
      expect(inline.json()).toMatchObject({ body: "My fate " + fate.total, rollId: fate.id });
      for (const record of [pool, fate]) {
        const replay = await app.inject({ method: "GET", url: path + "/rolls/" + record.id + "/verify", headers: headers(player) });
        expect(replay.json()).toMatchObject({ verified: true, recomputed: { total: record.total } });
      }
      expect(store.state.rolls).toHaveLength(before + 2);
    } finally {
      await app.close();
    }
  });

  it("checks partial edits against the saved macro without publishing a private formula", async () => {
    const { app, store, create } = await harness();
    try {
      const macro = await create(" Secret ", " /gmroll 1d20 ", "gm_only");
      expect(macro).toMatchObject({ name: "Secret", formula: "/gmroll 1d20" });
      const patch = (fields: Partial<DiceMacro>) => app.inject({
        method: "PATCH", url: "/api/v1/dice-macros/" + macro.id, headers: headers(gm),
        payload: { ...fields, expectedUpdatedAt: macro.updatedAt }
      });
      const invalid = await patch({ visibility: "public" });
      expect(invalid.statusCode).toBe(400);
      expect(store.state.diceMacros.find((row) => row.id === macro.id)).toEqual(macro);
      const renamed = await patch({ name: "  Trap  " });
      expect(renamed.statusCode, renamed.body).toBe(200);
      expect(renamed.json()).toMatchObject({ name: "Trap", formula: "/gmroll 1d20", visibility: "gm_only" });
      expect(store.state.auditLogs.filter((row) => row.targetId === macro.id).map((row) => row.action))
        .toEqual(["diceMacro.create", "diceMacro.update"]);
    } finally {
      await app.close();
    }
  });

  it("recomputes owned fields, rolls once on retries and stores a verifiable number-only expression", async () => {
    const { app, actor, create, roll, store } = await harness();
    try {
      const saved = await create("Hold the bridge", "1d20 + @attributes.strength + @proficiencyBonus + @ask.terrain");
      const macro: DiceMacroReview = {
        macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt, actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt,
        visibility: "public", d20: "advantage", inputs: [{ name: "terrain", value: -1 }],
      };
      const count = store.state.rolls.length;
      const key = randomUUID();
      const response = await roll(player, "2d20kh1+2+2-1", macro, {}, key);
      expect(response.statusCode, response.body).toBe(200);
      const record = response.json();
      expect(record).toMatchObject({ label: saved.name, formula: "2d20kh1+2+2-1", visibility: "public", userId: player });
      const message = store.state.chat.find((item) => item.rollId === record.id);
      expect(message?.body).toBe(saved.name + ": " + record.formula + " = " + record.total);
      expect(JSON.stringify([record, message])).not.toMatch(/@|act_valen|terrain|attributes|proficiencyBonus|macroId/);
      const verify = await app.inject({ method: "GET", url: path + "/rolls/" + record.id + "/verify", headers: headers(gm) });
      expect(verify.json()).toMatchObject({ verified: true, expected: { total: record.total } });
      const retry = await roll(player, record.formula, macro, {}, key);
      expect(retry.json()).toEqual(record);
      expect((await roll(player, "2d20kh1+2+2+2", macro, {}, key)).statusCode).toBe(409);
      expect(store.state.rolls).toHaveLength(count + 1);
      expect(store.state.chat.filter((row) => row.rollId === record.id)).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("rejects stale macros, changed sheets, wrong accounts and mismatched reviews without rolling", async () => {
    const { app, actor, create, roll, store } = await harness();
    try {
      const saved = await create("Steady hand", "1d20+@abilities.dex.mod");
      const macro: DiceMacroReview = {
        macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt, actorId: actor.id,
        expectedActorUpdatedAt: actor.updatedAt, visibility: "public", inputs: [],
      };
      const count = store.state.rolls.length;
      const messages = store.state.chat.length;
      expect((await roll(player, "1d20+15", macro)).statusCode).toBe(409);
      expect((await roll(player, "1d20+1", macro, { expectedUserId: gm })).statusCode).toBe(403);
      expect((await roll(player, "1d20+1", macro, { visibility: "gm_only" })).statusCode).toBe(400);
      expect((await roll(player, "1d20+1", macro, { label: "Spoofed roll" })).statusCode).toBe(400);
      expect((await roll(player, "1d20+1", { ...macro, expectedActorUpdatedAt: undefined })).statusCode).toBe(400);
      expect((await roll(player, "1d20+1", { ...macro, expectedActorUpdatedAt: "2025-01-01T00:00:00.000Z" })).statusCode).toBe(409);
      expect((await roll(player, "1d20+1", { ...macro, actorId: "unavailable" })).statusCode).toBe(404);
      actor.ownerUserId = gm;
      expect((await roll(player, "1d20+1", macro)).statusCode).toBe(404);
      actor.ownerUserId = player;
      const edited = await app.inject({ method: "PATCH", url: "/api/v1/dice-macros/" + saved.id, headers: headers(gm),
        payload: { formula: "1d6+2", expectedUpdatedAt: saved.updatedAt } });
      expect(edited.statusCode, edited.body).toBe(200);
      expect((await roll(player, "1d20+1", macro)).statusCode).toBe(409);
      expect(store.state.rolls).toHaveLength(count);
      expect(store.state.chat).toHaveLength(messages);
    } finally {
      await app.close();
    }
  });

  it("keeps GM macros private in the roster, chat, history and stale queued requests", async () => {
    const { app, create, roll } = await harness();
    try {
      const hidden = await create("Secret reaction", "1d20+811", "gm_only");
      const macro: DiceMacroReview = { macroId: hidden.id, expectedMacroUpdatedAt: hidden.updatedAt, visibility: "gm_only", inputs: [] };
      const denied = await roll(player, hidden.formula, macro);
      expect(denied.statusCode).toBe(404);
      expect(denied.body).not.toContain(hidden.name);
      expect((await roll(gm, hidden.formula, { ...macro, visibility: "public" })).statusCode).toBe(400);
      const response = await roll(gm, hidden.formula, macro);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ visibility: "gm_only", label: hidden.name });
      const id = response.json().id;
      for (const url of [path + "/dice-macros", path + "/rolls", path + "/snapshot", "/api/v1/chat/messages?campaignId=" + campaignId]) {
        const view = await app.inject({ method: "GET", url, headers: headers(player) });
        expect(view.statusCode, url).toBe(200);
        expect(view.body).not.toContain(hidden.name);
        expect(view.body).not.toContain(id);
      }
      const changed = await app.inject({ method: "PATCH", url: "/api/v1/dice-macros/" + hidden.id, headers: headers(gm),
        payload: { expectedUpdatedAt: hidden.updatedAt, visibility: "public" } });
      expect(changed.statusCode).toBe(200);
      expect((await roll(gm, hidden.formula, macro)).statusCode).toBe(409);
      expect((await roll(gm, "/gmroll 1d6")).json()).toMatchObject({ visibility: "gm_only" });
    } finally {
      await app.close();
    }
  });

  it("accepts personal prompts without sharing their names and rejects arbitrary paths or omitted answers", async () => {
    const { app, roll } = await harness();
    try {
      const macro: DiceMacroReview = { template: "d4+@ask.impact", inputs: [{ name: "impact", value: 3 }], visibility: "public" };
      const result = await roll(player, "d4+3", macro);
      expect(result.statusCode, result.body).toBe(200);
      expect(result.json()).toMatchObject({ formula: "d4+3", label: "Table roll" });
      expect(result.body).not.toContain("impact");
      expect((await roll(player, "d4+@ask.impact")).statusCode).toBe(400);
      expect((await roll(player, "d4+@attributes.dexterity")).statusCode).toBe(400);
      expect((await roll(player, "d4+3", { ...macro, inputs: [] })).statusCode).toBe(400);
      expect((await roll(player, "d4+3", { ...macro, template: "/gmroll d4+@ask.impact" })).statusCode).toBe(400);
      expect((await roll(player, "d4+3", { ...macro, inputs: [...macro.inputs, ...macro.inputs] })).statusCode).toBe(400);
      for (const formula of ["/gmroll 1d20", "@notes.secret", "1d20+@hp.current", "@skills.prototype", "d20+@ask.bad.key"]) {
        const create = await app.inject({ method: "POST", url: path + "/dice-macros", headers: headers(gm), payload: { name: "Bad", formula } });
        expect(create.statusCode, formula).toBe(400);
      }
    } finally {
      await app.close();
    }
  });
});
