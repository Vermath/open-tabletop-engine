import { createTimestamped, type Actor, type Dnd5eSrdSpellPreparationPreviewResponse, type Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";
import { planSpellPreparation } from "./prepare-class-spells.js";

const system = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
const player = "usr_demo_player";
const cleric = {
  creationMode: "level-one-srd", templateId: "cleric", name: "Jona Light", ownerUserId: player,
  backgroundId: "acolyte", speciesId: "dwarf", abilityScoreIncreases: { wisdom: 2, intelligence: 1 },
  classSkillProficiencies: ["medicine", "persuasion"], originLanguageChoices: ["dwarvish", "elvish"], classLanguageChoices: [],
  classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a",
  classEquipmentChoices: { "holy-symbol": "holy-symbol-amulet" }, backgroundEquipmentChoices: { "holy-symbol": "holy-symbol-emblem" },
  weaponMasteryChoices: [], divineOrder: "protector", classCantripChoices: ["guidance", "sacred-flame", "spare-the-dying"],
  classPreparedSpellChoices: ["bless", "command", "cure-wounds", "healing-word"],
  backgroundMagicInitiateCantrips: ["light", "thaumaturgy"], backgroundMagicInitiateSpell: "sanctuary",
  backgroundMagicInitiateAbility: "wisdom",
};
const select = (className: string, compendiumEntryId: string) => ({ className, compendiumEntryId });

async function scenario(backgroundMagicInitiateAbility = "wisdom") {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const post = (path: string, payload: object, key: string, userId = player) => app.inject({
    method: "POST", url: system + path, payload, headers: { "x-user-id": userId, "idempotency-key": key },
  });
  const created = await post("/characters", { ...cleric, backgroundMagicInitiateAbility }, "cleric-creation", "usr_demo_gm");
  expect(created.statusCode, created.body).toBe(200);
  const actor = store.state.actors.find((entry) => entry.id === created.json().actor.id)!;
  // A rejected action restores the store snapshot. Re-read after each response.
  const current = () => store.state.actors.find((entry) => entry.id === actor.id)!;
  const spells = () => store.state.items.filter((entry) => entry.actorId === actor.id && entry.type === "spell");
  const normal = spells().filter((spell) => spell.data.prepared && !spell.data.alwaysPrepared && !spell.data.cantrip);
  const original = normal.find((spell) => spell.name === "Command")!;
  const revisions = () => ({ expectedActorUpdatedAt: current().updatedAt, expectedItemUpdatedAt: Object.fromEntries(
    spells().map((spell) => [spell.id, spell.updatedAt])) });
  const chosen = normal.filter((spell) => spell !== original).map((spell) => spell.id);
  const request = { timing: "long-rest", selectedSpellIds: chosen, ...revisions(), newClassSpells: [select("Cleric", "guiding-bolt")] };
  const path = "/actors/" + actor.id;
  const review = (input = {}, key = "spell-preview") => post(path + "/spell-preparation/preview", { ...request, ...input }, key);
  const apply = (input = {}, key = "spell-apply") => post(path + "/spell-preparation/apply",
    { preparedPreviewKey: "spell-preview", ...revisions(), ...input }, key);
  const sheet = () => app.inject({ method: "GET", url: system + path + "/sheet", headers: { "x-user-id": player } });
  return { app, current, normal, spells, original, review, apply, request, sheet, post, path };
}

describe("Long Rest class lists", () => {
  it("retains GM approval through ordinary preparation but flags a new class grant for review", async () => {
    const { app, current, spells, original, review, apply, post, path } = await scenario();
    try {
      expect((await review()).statusCode).toBe(200);
      expect((await apply()).statusCode).toBe(200);
      const list = "/api/v1/campaigns/camp_demo/dnd/character-reviews";
      const entry = async () => {
        const response = await app.inject({ method: "GET", url: list, headers: { "x-user-id": player } });
        expect(response.statusCode).toBe(200);
        return response.json().entries.find((item: { actor: Actor }) => item.actor.id === current().id);
      };
      const before = await entry();
      const submitted = await app.inject({
        method: "POST", url: list + "/" + current().id + "/submit",
        headers: { "x-user-id": player, "idempotency-key": "spells-submit" },
        payload: { expectedActorUpdatedAt: before.expectedActorUpdatedAt, expectedItemUpdatedAt: before.expectedItemUpdatedAt }
      });
      expect(submitted.statusCode, submitted.body).toBe(200);
      const approved = await app.inject({
        method: "POST", url: list + "/" + current().id + "/decision",
        headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "spells-approve" },
        payload: { action: "approve", expectedActorUpdatedAt: submitted.json().expectedActorUpdatedAt, expectedFingerprint: submitted.json().review.fingerprint }
      });
      expect(approved.statusCode, approved.body).toBe(200);
      const otherIds = spells().filter((spell) => spell.data.prepared && !spell.data.alwaysPrepared &&
        !spell.data.cantrip && spell.data.compendiumId !== "guiding-bolt").map((spell) => spell.id);
      async function change(key: string, choices: Record<string, unknown>) {
        const revisions = { expectedActorUpdatedAt: current().updatedAt, expectedItemUpdatedAt: Object.fromEntries(spells().map((spell) => [spell.id, spell.updatedAt])) };
        const preview = await post(path + "/spell-preparation/preview", { timing: "long-rest", ...revisions, ...choices }, key);
        expect(preview.json()).toMatchObject({ status: "ready" });
        const result = await post(path + "/spell-preparation/apply", { preparedPreviewKey: key, ...revisions }, key + "-apply");
        expect(result.statusCode, result.body).toBe(200);
      }
      await change("owned-swap", { selectedSpellIds: [...otherIds, original.id] });
      expect(await entry()).toMatchObject({ stale: false, effectiveStatus: "approved" });
      await change("new-swap", { selectedSpellIds: otherIds, newClassSpells: [select("Cleric", "detect-magic")] });
      expect(await entry()).toMatchObject({ stale: true, effectiveStatus: "stale" });
    } finally { await app.close(); }
  });

  it("previews a new SRD spell without writing, then uses the exact reviewed id, class and action on the owner’s sheet", async () => {
    const { app, current, spells, original, review, apply, request, sheet } = await scenario();
    try {
      const before = structuredClone({ actor: current(), spells: spells() });
      expect((await sheet()).json().spellClasses).toEqual([expect.objectContaining({
        className: "Cleric", classLevel: 1, timing: "long-rest", capacity: 4, maxSpellLevel: 1,
        canChooseClassSpells: true, ability: "wisdom", replacements: "any",
      })]);
      const preview = await review();
      expect(preview.statusCode, preview.body).toBe(200);
      const plan = preview.json<Dnd5eSrdSpellPreparationPreviewResponse>();
      expect(plan.status).toBe("ready");
      const grant = plan.changes.find((change) => change.grant);
      expect(grant).toMatchObject({
        name: "Guiding Bolt", fromPrepared: false, toPrepared: true, compendiumEntryId: "guiding-bolt",
        grant: { className: "Cleric", level: 1, contentVersion: expect.any(String) },
      });
      expect(plan.itemUpdatedAt).toEqual(request.expectedItemUpdatedAt);
      expect(plan.selectedSpellIds).toContain(grant!.itemId);
      expect((await review()).json()).toEqual(plan);
      expect((await apply({ newClassSpells: [select("Cleric", "bane")] }, "unreviewed")).statusCode).toBe(400);
      expect({ actor: current(), spells: spells() }).toEqual(before);
      const exact = { expectedActorUpdatedAt: plan.actorUpdatedAt, expectedItemUpdatedAt: plan.itemUpdatedAt };
      const committed = await apply(exact);
      expect(committed.statusCode, committed.body).toBe(200);
      expect((await apply(exact)).json()).toEqual(committed.json());
      const actor = current();
      expect(spells().find((spell) => spell.id === original.id)!.data.prepared).toBe(false);
      expect(spells()).toHaveLength(before.spells.length + 1);
      const added = spells().find((spell) => spell.id === grant!.itemId);
      expect(added).toMatchObject({
        actorId: actor.id, createdAt: actor.updatedAt, updatedAt: actor.updatedAt,
        data: { classSpell: true, prepared: true, preparedForClass: "Cleric", spellcastingAbility: "wisdom",
          spellSources: [{ kind: "class", className: "Cleric" }], damageFormula: "4d6" },
      });
      expect(actor.data.spellcasting).toMatchObject({ preparedSpellsByClass: { Cleric: expect.arrayContaining(["guiding-bolt"]) } });
      expect(actor.data.spellSlots).toEqual(before.actor.data.spellSlots);
      const rolls = (await sheet()).json().quickRolls;
      expect(rolls).toContainEqual(expect.objectContaining({ id: "spell-" + grant!.itemId + "-attack" }));
      expect(rolls).not.toContainEqual(expect.objectContaining({ id: "spell-" + original.id + "-effect" }));
    } finally { await app.close(); }
  });

  it("allows a Wisdom copy of an origin spell cast with Charisma and keeps the original free use separate", async () => {
    const { app, spells, review, apply } = await scenario("charisma");
    try {
      const copies = () => spells().filter((spell) => spell.data.compendiumId === "sanctuary");
      const original = structuredClone(copies()[0]!);
      const result = await review({ newClassSpells: [select("Cleric", "sanctuary")] });
      expect(result.json().status, result.body).toBe("ready");
      const applied = await apply();
      expect(applied.statusCode, applied.body).toBe(200);
      expect(copies()).toHaveLength(2);
      expect(copies()).toContainEqual(original);
      const spell = copies().find((entry) => entry.data.classSpell);
      expect(spell?.data).toMatchObject({ prepared: true, spellcastingAbility: "wisdom", preparedForClass: "Cleric" });
      expect(spell?.data.freeCastResource).toBeUndefined();
    } finally { await app.close(); }
  });

  it("casts a prepared class ritual without a slot and refuses an invalid or silently substituted resource", async () => {
    const { app, current, review, apply, sheet, post, path } = await scenario();
    try {
      const plan = (await review({ newClassSpells: [select("Cleric", "detect-magic")] })).json<Dnd5eSrdSpellPreparationPreviewResponse>();
      const grant = plan.changes.find((change) => change.grant)!;
      expect(plan.ritualCastableSpellIds).toContain(grant.itemId);
      expect((await apply()).statusCode).toBe(200);
      const rollId = "spell-" + grant.itemId + "-effect";
      expect((await sheet()).json().quickRolls).toContainEqual(expect.objectContaining({
        id: rollId, metadata: expect.objectContaining({ ritualSource: "prepared", ritualCastable: true }),
      }));
      const before = structuredClone(current().data.spellSlots);
      const route = path + "/roll";
      const options = { rollId, consumeResources: true, commit: false, prepare: true, visibility: "gm_only" };
      for (const [i, invalid] of [
        { spellSlotLevel: 0 }, { spellSlotLevel: 1.5 }, { spellSlotLevel: 10 },
        { spellSlotLevel: 1, useFreeResource: true }, { ritualCast: true, usePactSlot: true }
      ].entries()) {
        const denied = await post(route, { ...options, ...invalid }, "invalid-slot-" + i);
        expect(denied.statusCode, denied.body).toBe(400);
      }
      const wrong = await post(route, { ...options, useFreeResource: true }, "free-ineligible");
      expect(wrong.statusCode, wrong.body).toBe(409);
      const preview = await post(route, { ...options, ritualCast: true }, "class-ritual-preview");
      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json().resolution.action.metadata).toMatchObject({ ritualSource: "prepared", ritualCast: true });
      const cast = await post(route, { preparedPreviewKey: "class-ritual-preview", expectedUpdatedAt: current().updatedAt }, "class-ritual-cast");
      expect(cast.statusCode, cast.body).toBe(200);
      expect(cast.json().usage).toMatchObject({ consumed: [], ritualCast: true });
      expect(current().data.spellSlots).toEqual(before);
    } finally { await app.close(); }
  });

  it("denies unowned access, malformed and ineligible grants, timing, capacity and stale changes without writing", async () => {
    const { app, current, normal, spells, original, review, apply } = await scenario();
    try {
      const before = structuredClone({ actor: current(), spells: spells() });
      current().ownerUserId = "usr_demo_gm";
      expect((await review({}, "non-owner")).statusCode).toBe(403);
      current().ownerUserId = player;
      const want = select("Cleric", "guiding-bolt");
      const forbidden: unknown[] = [
        null, "guiding-bolt", [{ ...want, level: 9 }], [want, want], [select("Wizard", "magic-missile")],
        ...["fireball", "sanctuary", "cure-wounds", "light", "spiritual-weapon", "campaign-item:one", "dagger"]
          .map((id) => [select("Cleric", id)]),
      ];
      for (const [index, newClassSpells] of forbidden.entries()) {
        const denied = await review({ newClassSpells }, "invalid-" + index);
        expect(denied.statusCode, denied.body).toBe(400);
      }
      for (const [code, options] of [
        ["timing_mismatch", { timing: "class-level" }],
        ["capacity_exceeded", { selectedSpellIds: normal.map((spell) => spell.id) }],
      ] as const) {
        const blocked = await review(options, code);
        expect(blocked.json()).toMatchObject({ status: "blocked", blockers: expect.arrayContaining([expect.objectContaining({ code })]) });
        expect((await apply({ preparedPreviewKey: code }, "refuse-" + code)).statusCode).toBe(409);
      }
      expect((await review()).json().status).toBe("ready");
      expect({ actor: current(), spells: spells() }).toEqual(before);
      spells().find((spell) => spell.id === original.id)!.updatedAt = new Date(Date.parse(original.updatedAt) + 1).toISOString();
      expect((await apply()).statusCode).toBe(409);
      expect(spells()).toHaveLength(before.spells.length);
      expect(current()).toEqual(before.actor);
    } finally { await app.close(); }
  });

  it("uses class access instead of total character level and keeps two independent grants of a shared spell", () => {
    const store = new MemoryStateStore();
    const actor: Actor = createTimestamped("act", {
      campaignId: "camp_demo", systemId: "dnd-5e-srd", type: "character", name: "Reed", permissions: {},
      data: { class: "Cleric", level: 6, classes: [{ className: "Cleric", level: 1 }, { className: "Druid", level: 5 }] },
    });
    const changes = (newClassSpells: ReturnType<typeof select>[], owned: Item[] = []) =>
      planSpellPreparation(store, actor, owned, { timing: "long-rest", selectedSpellIds: [], newClassSpells });
    expect(changes([select("Cleric", "spiritual-weapon")])).toHaveProperty("error");
    const result = changes([select("Druid", "cure-wounds"), select("Cleric", "cure-wounds")]);
    expect(result).toMatchObject({ plan: { status: "ready", capacity: { classes: [
      { className: "Cleric", selected: 1 }, { className: "Druid", selected: 1 },
    ] } } });
    if ("error" in result) throw new Error(result.error);
    expect(result.additions[0]!.id).not.toBe(result.additions[1]!.id);
    expect(changes([select("Cleric", "cure-wounds")], result.additions)).toHaveProperty("error");
  });
});
