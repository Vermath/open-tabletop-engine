import { createTimestamped, type Actor } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

let app: Awaited<ReturnType<typeof buildApp>>;
afterEach(async () => { await app?.close(); });

async function setup(threatId: string, size: string, current = 30) {
  const store = new MemoryStateStore();
  store.state.combats = [];
  const target: Actor = createTimestamped("act", {
    campaignId: "camp_demo", systemId: "dnd-5e-srd", permissions: {}, type: "character", name: "Ranger",
    data: { size, hp: { current, max: 30 } },
  });
  store.state.actors.push(target);
  app = await buildApp({ store });
  const base = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
  const headers = { "x-user-id": "usr_demo_gm" };
  const placed = await app.inject({ method: "POST", url: base + "/monsters", headers: { ...headers, "idempotency-key": "place-attacker" }, payload: { threatId, name: "Attacker" } });
  expect(placed.statusCode, placed.body.slice(0, 160)).toBe(200);
  const { actor, sheet } = placed.json();
  const post = (payload: object, key: string) => app.inject({
    method: "POST", url: base + "/actors/" + actor.id + "/roll",
    headers: { ...headers, "idempotency-key": "attack-" + key }, payload: { expectedUpdatedAt: actor.updatedAt, ...payload },
  });
  const data = () => store.state.actors.find(row => row.id === target.id)!.data;
  const prepare = (rollId: string, options: object) => post({ rollId, targetActorId: target.id, applyEffect: true, prepare: true, ...options }, "preview");
  const commit = (preparedPreviewKey: string) => post({ preparedPreviewKey }, "commit");
  return { data, prepare, commit, sheet, target, store };
}

describe("monster attack effects from placement through confirmation", () => {
  it.each([
    ["giant-goat", "ram", "Large", {}, "1d6+3", false],
    ["giant-goat", "ram", "Large", { effectChoice: "charge" }, "1d6+3+2d4", true],
    ["gibbering-mouther", "bite", "Medium", {}, "2d6", true],
    ["gibbering-mouther", "bite", "Large", {}, "2d6", false],
  ] as const)("prepares and applies %s %s against %s with %j once", async (id, action, size, options, formula, prone) => {
    const { data, prepare, commit } = await setup(id, size);
    const response = await prepare("monster-" + action + "-damage", options);
    expect(response.statusCode, response.body.slice(0, 340)).toBe(200);
    const preview = response.json();
    expect(preview.status).toBe("ready");
    expect(preview.rolls[0].formula).toBe(formula);
    expect(data().hp).toMatchObject({ current: 30 });
    const saved = await commit(preview.preparation.preparedPreviewKey);
    expect(saved.statusCode, saved.body.slice(0, 340)).toBe(200);
    expect(saved.json().roll).toMatchObject({ formula, total: preview.rolls[0].total, terms: preview.rolls[0].terms });
    expect((await commit(preview.preparation.preparedPreviewKey)).headers["idempotency-replayed"]).toBe("true");
    expect(data().hp).toMatchObject({ current: 30 - preview.rolls[0].total });
    expect(data().conditions).toMatchObject(prone ? [{ id: "prone" }] : []);
  });

  it("rejects a confirmed Ram against a known Huge target without rolling or spending", async () => {
    const { prepare, store } = await setup("giant-goat", "Huge");
    const before = structuredClone(store.state.actors);
    const count = store.state.rolls.length;
    const response = await prepare("monster-ram-damage", { effectChoice: "charge" });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "conflict", message: expect.stringContaining("Large or smaller") });
    expect(response.json().preparation?.preparedPreviewKey).toBeUndefined();
    expect(store.state.actors).toEqual(before);
    expect(store.state.rolls).toHaveLength(count);
  });

  it("shows a lethal Bite for review before committing death without removing the actor", async () => {
    const { data, prepare, commit } = await setup("gibbering-mouther", "Large", 1);
    const preview = (await prepare("monster-bite-damage", {})).json();
    expect(preview.resolution.conditions).toMatchObject([{ conditionId: "dead" }]);
    expect(data().hp).toMatchObject({ current: 1 });
    expect((await commit(preview.preparation.preparedPreviewKey)).statusCode).toBe(200);
    expect(data()).toMatchObject({ hp: { current: 0 }, lifeState: "dead", conditions: [{ id: "dead" }] });
  });

  it.each(["success", "failure"] as const)("checks the Spittle area, save and radiant damage on %s", async (save) => {
    const { data, prepare, commit, target, sheet } = await setup("gibbering-mouther", "Medium");
    expect(sheet.quickRolls).toContainEqual(expect.objectContaining({
      id: "monster-blinding-spittle-damage", formula: "2d6", metadata: expect.objectContaining({
        range: "30 ft.", area: "10-foot-radius sphere", save: { ability: "dexterity", dc: 10 }, damageType: "radiant", recharge: "5-6",
      }),
    }));
    const response = await prepare("monster-blinding-spittle-damage", { saveOutcomes: { [target.id]: save } });
    expect(response.statusCode, response.body.slice(0, 340)).toBe(200);
    const preview = response.json();
    expect(preview.status).toBe("ready");
    const saved = await commit(preview.preparation.preparedPreviewKey);
    expect(saved.statusCode, saved.body.slice(0, 340)).toBe(200);
    expect(data().hp).toMatchObject({ current: 30 - (save === "success" ? 0 : preview.rolls[0].total) });
    expect(data().conditions ?? []).toMatchObject(save === "success" ? [] : [{ id: "blinded" }]);
  });
});
