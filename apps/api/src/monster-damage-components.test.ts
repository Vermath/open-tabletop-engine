import { createTimestamped, type Actor, type DiceRoll } from "@open-tabletop/core";
import { dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

let app: Awaited<ReturnType<typeof buildApp>>;
afterEach(async () => { await app?.close(); });

async function reviewBite(variant?: "edited" | "unlisted") {
  const store = new MemoryStateStore();
  store.state.combats = [];
  const base = { campaignId: "camp_demo", systemId: "dnd-5e-srd", permissions: {} };
  const spider: Actor = createTimestamped("act", {
    ...base, type: "monster", name: "Spider", data: structuredClone(dnd5eSrdMonsterActorData("giant-spider")!)
  });
  const monster = spider.data.monster as { threatId: string; statBlock: { actions: { name: string; damageFormula?: string }[] } };
  if (variant === "edited") monster.statBlock.actions.find((action) => action.name === "Bite")!.damageFormula = "1d8+4+2d6";
  if (variant === "unlisted") monster.threatId = "custom-spider";
  const target: Actor = createTimestamped("act", {
    ...base, type: "character", name: "Scout",
    data: { hp: { current: 30, max: 30 }, resistance: ["piercing"], immunity: ["poison"] }
  });
  store.state.actors.push(spider, target);
  app = await buildApp({ store });
  const expectedUpdatedAt = spider.updatedAt;
  const post = (key: string, payload: object) => app.inject({
    method: "POST", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + spider.id + "/roll",
    headers: { "x-user-id": "usr_demo_gm", "idempotency-key": key },
    payload: { expectedUpdatedAt, ...payload }
  });
  const hp = () => store.state.actors.find((actor) => actor.id === target.id)!.data.hp;
  const before = structuredClone(store.state.actors);
  const counts = () => [store.state.rolls.length, store.state.chat.length, store.state.dndRulesMutations.length];
  const initial = counts();
  const result = await post("review-bite", {
    rollId: "monster-bite-damage", targetActorId: target.id, applyEffect: true, prepare: true
  });
  expect(result.statusCode, result.body.slice(0, 320)).toBe(200);
  expect(store.state.actors).toEqual(before);
  expect(counts()).toEqual(initial);
  const preview = result.json();
  expect(preview.status).toBe("ready");
  const commit = async () => {
    const saved = await post("apply-bite", { preparedPreviewKey: preview.preparation.preparedPreviewKey });
    expect(saved.statusCode, saved.body.slice(0, 320)).toBe(200);
    return saved;
  };
  return { preview, commit, hp, target, store, counts, initial };
}

describe("reviewed monster damage outside combat", () => {
  it("uses the reviewed bite dice for piercing resistance and poison immunity exactly once", async () => {
    const { preview, commit, hp, target, store, counts, initial } = await reviewBite();
    const bite: Pick<DiceRoll, "formula" | "terms" | "total"> = preview.rolls[0];
    expect(bite.formula).toBe("1d8+3+2d6");
    expect(bite.terms).toMatchObject([
      { type: "die", sides: 8, count: 1 }, { type: "modifier", value: 3 }, { type: "die", sides: 6, count: 2 }
    ]);
    const piercing = bite.terms[0]!.results![0]! + 3;
    const poison = bite.terms[2]!.results!.reduce((sum, die) => sum + die, 0);
    expect(bite.total).toBe(piercing + poison);
    const amount = Math.floor(piercing / 2);
    const effect = {
      type: "damage", targetActorId: target.id, amount, before: 30, after: 30 - amount,
      damageTypes: ["piercing", "poison"], resistance: ["piercing"], immunity: ["poison"]
    };
    expect(preview.resolution.effects).toMatchObject([effect]);
    expect(preview.resolution.action.metadata.damageBreakdown).toEqual({ piercing, poison });
    expect(preview.resolution.manualResolutionRequired).toBeUndefined();
    const saved = await commit();
    expect(saved.json().effect).toMatchObject(effect);
    expect(saved.json().resolution.action.metadata.damageBreakdown).toEqual({ piercing, poison });
    expect(saved.json().roll).toMatchObject({ formula: bite.formula, terms: bite.terms, total: bite.total });
    expect(hp()).toEqual({ current: 30 - amount, max: 30 });
    const retry = await commit();
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json().roll).toEqual(saved.json().roll);
    expect(store.state.rolls.at(-1)).toMatchObject({ id: saved.json().roll.id, terms: bite.terms, total: bite.total });
    expect(hp()).toEqual({ current: 30 - amount, max: 30 });
    expect(counts()).toEqual(initial.map((count) => count + 1));
  });

  it.each(["edited", "unlisted"] as const)("keeps an %s mixed bite manual even with the same dice groups", async (variant) => {
    const { preview, commit, hp } = await reviewBite(variant);
    expect(preview.rolls[0].formula).toBe(variant === "edited" ? "1d8+4+2d6" : "1d8+3+2d6");
    expect(preview.resolution.manualResolutionRequired).toMatchObject({ supportStatus: "manual" });
    expect(preview.resolution.action.metadata.damageBreakdown).toBeUndefined();
    expect(preview.resolution.effects).toEqual([]);
    const saved = (await commit()).json();
    expect(saved.roll.terms).toEqual(preview.rolls[0].terms);
    expect(saved.resolution.manualResolutionRequired).toMatchObject({ supportStatus: "manual" });
    expect(saved.effects).toEqual([]);
    expect(hp()).toEqual({ current: 30, max: 30 });
  });
});
