import { createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const system = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
const key = (value: string) => ({ ...gm, "idempotency-key": value });
const wizard = {
  creationMode: "level-one-srd", templateId: "wizard", name: "Vesper", ownerUserId: "usr_demo_player",
  backgroundId: "sage", speciesId: "elf", abilityScoreIncreases: { intelligence: 2, constitution: 1 },
  classSkillProficiencies: ["insight", "investigation"], originLanguageChoices: ["common-sign-language", "dwarvish"],
  classLanguageChoices: [], elfLineage: "high-elf", elfCantrip: "prestidigitation", speciesSpellcastingAbility: "intelligence",
  classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", weaponMasteryChoices: [],
  classCantripChoices: ["fire-bolt", "light", "mage-hand"],
  wizardSpellbookChoices: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"],
  classPreparedSpellChoices: ["burning-hands", "detect-magic", "magic-missile", "shield"],
  backgroundMagicInitiateCantrips: ["ray-of-frost", "shocking-grasp"], backgroundMagicInitiateSpell: "chromatic-orb",
  backgroundMagicInitiateAbility: "intelligence"
};

function caster(app: Awaited<ReturnType<typeof buildApp>>, actor: Actor) {
  const path = system + "/actors/" + actor.id;
  return {
    sheet: () => app.inject({ method: "GET", url: path + "/sheet", headers: gm }),
    preview: (payload: object) => app.inject({ method: "POST", url: path + "/roll", headers: gm, payload: { ...payload, commit: false } }),
    prepare: (id: string, payload: object) => app.inject({ method: "POST", url: path + "/roll", headers: key(id),
      payload: { ...payload, prepare: true, consumeResources: true, commit: false } }),
    commit: (id: string, preparedPreviewKey: string, expectedUpdatedAt: string, extra?: object) =>
      app.inject({ method: "POST", url: path + "/roll", headers: key(id), payload: { expectedUpdatedAt, preparedPreviewKey, ...extra } })
  };
}

describe("reviewed D&D spellcasting choices", () => {
  it("binds an unprepared spellbook ritual and rechecks provenance without spending any slot", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({ method: "POST", url: system + "/characters", headers: key("caster-create"), payload: wizard });
      expect(created.statusCode, created.body).toBe(200);
      const actor: Actor = created.json().actor;
      const api = caster(app, actor);
      const alarm = store.state.items.find((entry) => entry.actorId === actor.id && entry.name === "Alarm")!;
      expect(alarm.data).toMatchObject({ prepared: false, inSpellbook: true, ritual: true });
      const rollId = "spell-" + alarm.id + "-effect";
      const sheet = await api.sheet();
      expect(sheet.json().actorUpdatedAt).toBe(actor.updatedAt);
      expect(sheet.json().quickRolls).toContainEqual(expect.objectContaining({ id: rollId, metadata: expect.objectContaining({ ritualCastable: true }) }));
      const detect = store.state.items.find((entry) => entry.actorId === actor.id && entry.name === "Detect Magic")!;
      expect(detect.data).toMatchObject({ classSpell: true, minimumCharacterLevel: 3, speciesSpellResource: "elfLineageLevel3" });
      const detectId = "spell-" + detect.id + "-effect";
      expect(sheet.json().quickRolls).toContainEqual(expect.objectContaining({ id: detectId, metadata: expect.objectContaining({ ritualCastable: true }) }));
      const available = sheet.json().spells.find((entry: Item) => entry.id === detect.id);
      expect(available.data).toMatchObject({ prepared: true, alwaysPrepared: false });
      expect(available.data.freeCastResource).toBeUndefined();
      const normal = await api.preview({ rollId: detectId, consumeResources: true });
      expect(normal.json().resolution.resourceConsumption).toEqual([expect.objectContaining({ type: "spellSlot", key: "level1" })]);
      const tooEarly = await api.preview({ rollId: detectId, useFreeResource: true, consumeResources: true });
      expect(tooEarly.json().resolution.blocked).toMatchObject({ code: "casting_choice_invalid" });
      expect((await api.prepare("future-lineage", { rollId: detectId, useFreeResource: true })).statusCode).toBe(409);
      const unavailable = await api.preview({ rollId });
      expect(unavailable.json().resolution.blocked).toMatchObject({ code: "spell_not_prepared" });
      const invalid = await api.preview({ rollId: "ability-dexterity", ritualCast: true });
      expect(invalid.json().resolution.blocked).toMatchObject({ code: "casting_choice_invalid" });
      const denied = await app.inject({ method: "POST", url: system + "/actors/" + actor.id + "/roll",
        headers: { "x-user-id": "usr_demo_observer" }, payload: { rollId, ritualCast: true, commit: false } });
      expect([401, 403]).toContain(denied.statusCode);
      const request = { rollId, ritualCast: true, visibility: "gm_only" };
      for (const bad of [{ usePactSlot: true }, { spellSlotLevel: 2 }, { useFreeResource: true }, { resourceAmount: 1 }, { ritualCast: "true" }]) {
        expect((await api.preview({ ...request, ...bad })).statusCode).toBe(400);
        expect((await api.prepare("ritual-bad-" + Object.keys(bad)[0], { ...request, ...bad })).statusCode).toBe(400);
      }
      const preview = await api.preview({ ...request, consumeResources: true });
      expect(preview.json().resolution).toMatchObject({
        resourceConsumption: [], action: { metadata: { ritualCast: true } },
        warnings: expect.arrayContaining([expect.stringContaining("10 extra minutes")])
      });
      const prepared = await api.prepare("ritual-preview", request);
      expect(prepared.statusCode, prepared.body).toBe(200);
      expect(prepared.json().preparation.request).toMatchObject(request);
      expect((await api.commit("ritual-change", "ritual-preview", actor.updatedAt, { usePactSlot: true })).statusCode).toBe(400);
      const committed = await api.commit("ritual-commit", "ritual-preview", actor.updatedAt);
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json()).toMatchObject({
        usage: { ritualCast: true, consumed: [] }, roll: { visibility: "gm_only" }, actor: { data: { spellSlots: actor.data.spellSlots } }
      });
      const current = store.state.items.find((entry) => entry.id === alarm.id)!;
      current.data = { ...current.data, inSpellbook: false };
      const after = await api.preview(request);
      expect(after.statusCode).toBe(404);
      expect((await api.prepare("ritual-removed", request)).statusCode).toBe(404);
    } finally { await app.close(); }
  });

  it("uses the correct multiclass Pact Magic level, preserves ordinary slots and refuses a second spend", async () => {
    const store = new MemoryStateStore();
    const actor = createTimestamped("act", {
      id: "act_spell_pact", campaignId: "camp_demo", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_gm",
      type: "character" as const, name: "Sable", permissions: {},
      data: {
        class: "Warlock", level: 5, classes: [{ className: "Warlock", level: 3 }, { className: "Wizard", level: 2 }],
        attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 16, wisdom: 10, charisma: 14 },
        spellSlots: { level1: { current: 3, max: 3, recovery: "long" } },
        pactSlots: { level2: { current: 1, max: 2, recovery: "short" } }
      }
    }) satisfies Actor;
    const missile = createTimestamped("itm", {
      id: "itm_spell_missile", campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id,
      type: "spell" as const, name: "Magic Missile", data: { level: 1, prepared: true, damageFormula: "3d4+3", upcastFormula: "1d4+1", damageType: "force" }
    }) satisfies Item;
    store.state.actors.push(actor);
    store.state.items.push(missile);
    const app = await buildApp({ store });
    try {
      const api = caster(app, actor);
      const rollId = "spell-" + missile.id + "-damage";
      const request = { rollId, usePactSlot: true };
      const sheet = await api.sheet();
      expect(sheet.json().quickRolls).toContainEqual(expect.objectContaining({ id: rollId, metadata: expect.objectContaining({ pactSlotLevel: 2 }) }));
      const unavailable = await api.preview({ rollId, ritualCast: true });
      expect(unavailable.json().resolution.blocked).toMatchObject({ code: "ritual_cast_unavailable" });
      const invalid = await api.preview({ ...request, spellSlotLevel: 1 });
      expect(invalid.statusCode).toBe(400);
      const preview = await api.preview({ ...request, consumeResources: true });
      expect(preview.json().resolution.resourceConsumption).toEqual([expect.objectContaining({ type: "pactSlot", key: "level2", remaining: 0 })]);
      expect(preview.json().quickRoll.formula).toContain("+1d4");
      const prepared = await api.prepare("pact-preview", request);
      expect(prepared.statusCode, prepared.body).toBe(200);
      expect(prepared.json().preparation.request).toMatchObject(request);
      const revision = actor.updatedAt;
      const committed = await api.commit("pact-commit", "pact-preview", revision);
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json()).toMatchObject({
        usage: { slotLevel: 2, slotPool: "pactSlots", consumed: [{ type: "pactSlot", remaining: 0 }] },
        actor: { data: { spellSlots: { level1: { current: 3 } }, pactSlots: { level2: { current: 0 } } } }
      });
      const replay = await api.commit("pact-commit", "pact-preview", revision);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      const exhausted = await api.prepare("pact-empty", request);
      expect(exhausted.statusCode, exhausted.body).toBe(409);
      const standard = await api.preview({ rollId, consumeResources: true, spellSlotLevel: 1 });
      expect(standard.json().resolution.resourceConsumption).toEqual([expect.objectContaining({ type: "spellSlot", key: "level1", remaining: 2 })]);
    } finally { await app.close(); }
  });
});
