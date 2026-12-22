import { randomUUID } from "node:crypto";
import { createTimestamped, seedState, type Actor } from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo", systemId = "dnd-5e-srd", gm = "usr_demo_gm";
const base = `/api/v1/campaigns/${campaignId}/systems/${systemId}/actors`;
const close: Array<() => Promise<void>> = [];
afterEach(async () => { while (close.length) await close.pop()!(); });

async function table() {
  const state = seedState();
  const character = (id: string) => createTimestamped("act", { id, campaignId, systemId, ownerUserId: gm, name: id, type: "character", permissions: {}, data: {
    class: "Cleric", level: 5, speed: 30, hp: { current: 20, max: 30 }, proficiencyBonus: 3,
    attributes: { strength: 10, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 16, charisma: 10 },
    spellSlots: { level1: { current: 4, max: 4, recovery: "long" } },
  } }) satisfies Actor;
  state.actors.push(character("caster"), character("ally"));
  for (const id of ["bless", "shield-of-faith", "mage-armor"]) {
    const entry = dnd5eSrdCompendiumEntry(id)!;
    state.items.push(createTimestamped("itm", { id, campaignId, systemId, actorId: "caster", type: "spell", name: entry.name, data: { ...entry.data, compendiumId: id, prepared: true } }));
  }
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const send = async (method: "GET" | "POST" | "PATCH", url: string, payload?: object) => {
    const response = await app.inject({ method, url, headers: { "x-user-id": gm, "idempotency-key": randomUUID() }, payload });
    return { status: response.statusCode, body: response.json() };
  };
  const actor = (id: string) => store.state.actors.find((row) => row.id === id)!;
  const cast = async (id: string) => {
    const expectedUpdatedAt = actor("caster").updatedAt;
    const review = await send("POST", `${base}/caster/roll`,
      { rollId: `spell-${id}-effect`, consumeResources: true, applyEffect: true, targetActorId: "ally", prepare: true, expectedUpdatedAt });
    expect(review.body.status, JSON.stringify(review.body).slice(0, 400)).toBe("ready");
    const result = await send("POST", `${base}/caster/roll`, { preparedPreviewKey: review.body.preparation.preparedPreviewKey, expectedUpdatedAt });
    expect(result.status, JSON.stringify(result.body).slice(0, 400)).toBe(200);
  };
  const sheet = async () => {
    const { body } = await send("GET", `${base}/ally/sheet`);
    return { armorClass: body.data.armorClass as number, save: (body.quickRolls as Array<{ id: string; formula: string }>).find((roll) => roll.id === "save-wisdom")!.formula };
  };
  return { store, send, cast, sheet, actor };
}

describe("spell effects on the sheet", () => {
  it("changes the ally's rolls and Armor Class, and swaps them with the caster's concentration", async () => {
    const { cast, sheet, actor } = await table();
    const before = await sheet();
    await cast("bless");
    expect(await sheet()).toEqual({ ...before, save: `${before.save}+1d4` });
    await cast("shield-of-faith");
    expect(await sheet()).toEqual({ ...before, armorClass: before.armorClass + 2 });
    expect(actor("caster").data.spellSlots).toMatchObject({ level1: { current: 2 } });
  });

  it("lets the recipient end a spell once, and records it", async () => {
    const { store, send, cast, sheet, actor } = await table();
    const before = await sheet();
    await cast("mage-armor");
    expect((await sheet()).armorClass).toBe(15);
    const effect = (actor("ally").data.rulesEngine as { activeEffects: Array<{ id: string }> }).activeEffects[0]!;
    const end = () => send("PATCH", "/api/v1/actors/ally", { endPotionEffect: { id: effect.id, expectedUserId: gm, confirm: true }, expectedUpdatedAt: actor("ally").updatedAt });
    expect((await end()).status).toBe(200);
    expect(await sheet()).toEqual(before);
    expect(store.state.auditLogs.filter((row) => row.action === "actor.spellEnded")).toHaveLength(1);
    expect((await end()).status).toBe(409);
  });
});
