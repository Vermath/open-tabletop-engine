import { createTimestamped, emptyState, type Actor, type EngineState, type Item } from "@open-tabletop/core";
import {
  dnd5eSrdActionRolls, dnd5eSrdCharacterTemplate, dnd5eSrdCompendium, dnd5eSrdCompendiumEntry,
  dnd5eSrdSpellcastingClassProfile, useDnd5eSrdAction, type Dnd5eSrdSpellAdvancementPlan
} from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { dnd5eSrdSpellAdvancementPlanFromValue } from "./advancement-spells.js";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const gmHeaders = { "x-user-id": "usr_demo_gm" };
const characterRoute = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/characters";

const wizardCreation = {
  creationMode: "level-one-srd",
  templateId: "wizard",
  name: "Spell Advancement Wizard",
  ownerUserId: "usr_demo_player",
  backgroundId: "sage",
  speciesId: "elf",
  abilityScoreIncreases: { intelligence: 2, constitution: 1 },
  classSkillProficiencies: ["insight", "investigation"],
  originLanguageChoices: ["common-sign-language", "dwarvish"],
  classLanguageChoices: [],
  elfLineage: "high-elf",
  elfCantrip: "prestidigitation",
  speciesSpellcastingAbility: "intelligence",
  classEquipmentPackageId: "equipment-a",
  backgroundEquipmentPackageId: "equipment-a",
  weaponMasteryChoices: [],
  classCantripChoices: ["fire-bolt", "light", "mage-hand"],
  wizardSpellbookChoices: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"],
  classPreparedSpellChoices: ["burning-hands", "detect-magic", "magic-missile", "shield"],
  backgroundMagicInitiateCantrips: ["ray-of-frost", "shocking-grasp"],
  backgroundMagicInitiateSpell: "chromatic-orb",
  backgroundMagicInitiateAbility: "intelligence"
};

const clericCreation = {
  creationMode: "level-one-srd",
  templateId: "cleric",
  name: "Spell Advancement Cleric",
  ownerUserId: "usr_demo_player",
  backgroundId: "acolyte",
  speciesId: "dwarf",
  abilityScoreIncreases: { wisdom: 2, intelligence: 1 },
  classSkillProficiencies: ["medicine", "persuasion"],
  originLanguageChoices: ["dwarvish", "elvish"],
  classLanguageChoices: [],
  classEquipmentPackageId: "equipment-a",
  backgroundEquipmentPackageId: "equipment-a",
  classEquipmentChoices: { "holy-symbol": "holy-symbol-amulet" },
  backgroundEquipmentChoices: { "holy-symbol": "holy-symbol-emblem" },
  weaponMasteryChoices: [],
  divineOrder: "protector",
  classCantripChoices: ["guidance", "sacred-flame", "spare-the-dying"],
  classPreparedSpellChoices: ["bless", "command", "cure-wounds", "healing-word"],
  backgroundMagicInitiateCantrips: ["light", "thaumaturgy"],
  backgroundMagicInitiateSpell: "sanctuary",
  backgroundMagicInitiateAbility: "wisdom"
};

function actorSpells(store: MemoryStateStore, actor: Actor): Item[] {
  return store.state.items.filter((item) => item.actorId === actor.id && item.type === "spell");
}

function spellByEntryId(store: MemoryStateStore, actor: Actor, entryId: string): Item | undefined {
  return actorSpells(store, actor).find((item) => item.data.compendiumId === entryId || item.data.compendiumEntryId === entryId);
}

describe("reviewed D&D spell advancement API", () => {
  it("stores omitted mandatory spell choices only as a draft and refuses to commit that preview", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: { ...gmHeaders, "idempotency-key": "spell-adv-required-create" }, payload: { ...clericCreation, name: "Required Spell Choices Cleric" } });
      const actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
      const previewKey = "spell-adv-required-preview";
      const preview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": previewKey },
        payload: { operation: "advancement", hitPointMode: "fixed", prepare: true }
      });

      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json()).toEqual(expect.objectContaining({
        status: "blocked",
        draft: expect.objectContaining({ pendingAdvancement: expect.objectContaining({ status: "draft" }) }),
        blockers: expect.arrayContaining([expect.objectContaining({ path: "/classPreparedSpellChoices", code: "rules.choice_required" })])
      }));
      expect(preview.json().preparation).toBeUndefined();

      const commit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-required-commit" },
        payload: { preparedPreviewKey: previewKey, expectedUpdatedAt: actor.updatedAt }
      });
      expect(commit.statusCode).toBe(409);
      expect(commit.json().message).toContain("not ready to commit");
      expect(store.state.actors.find((candidate) => candidate.id === actor.id)?.data.level).toBe(1);
    } finally {
      await app.close();
    }
  });

  it.each([
    { className: "Ranger", id: "hunters-mark", capacity: 2 },
    { className: "Druid", id: "speak-with-animals", capacity: 4 }
  ])("grants $id on multiclass entry, preserving separate spells and casting without a slot", async ({ className, id, capacity }) => {
    const store = new MemoryStateStore();
    const actor: Actor = createTimestamped("act", {
      campaignId: "camp_demo", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_player", type: "character",
      name: "River", permissions: {}, data: {
        class: "Fighter", level: 1, attributes: { strength: 16, dexterity: 14, constitution: 14, intelligence: 8, wisdom: 14, charisma: 10 },
        hp: { current: 12, max: 12 }, hitDice: { current: 1, max: 1, size: "d10" }
      }
    });
    store.state.actors.push(actor);
    const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
    const app = await buildApp({ store });
    try {
      const path = async () => {
        const response = await app.inject({ method: "GET", url: base + "/advancement", headers: gmHeaders });
        expect(response.statusCode, response.body).toBe(200);
        return response.json().spellAdvancement.paths.find((row: { className: string }) => row.className === className);
      };
      expect(await path()).toMatchObject({ nextClassLevel: 1, alwaysPreparedSpellIds: [id], preparedSpellCapacity: capacity });
      const other: Item = createTimestamped("itm", {
        campaignId: actor.campaignId, actorId: actor.id, systemId: actor.systemId, type: "spell", name: "A gift",
        data: { ...dnd5eSrdCompendiumEntry(id)!.data, compendiumId: id, prepared: true, alwaysPrepared: true,
          originFeatSpell: true, spellcastingAbility: "intelligence", freeCastResource: "gift", freeCastResourceLabel: "Old gift" }
      });
      store.state.items.push(other);
      const original = structuredClone(other);
      for (const level of [1, 2]) {
        const catalog = await path();
        expect(catalog.alwaysPreparedSpellIds).toEqual([id]);
        const choices = catalog.eligibleSpells.map((row: { id: string }) => row.id).filter((key: string) => key !== id).slice(0, catalog.preparedSpellCapacity);
        const request = {
          operation: "advancement", prepare: true, hitPointMode: "fixed", className, classPreparedSpellChoices: choices,
          ...(level === 1 && className === "Ranger" && { multiclassSkillId: "survival", weaponMasteryChoices: ["longbow", "shortsword"] })
        };
        const post = (suffix: string, payload: Record<string, unknown>) => app.inject({
          method: "POST", url: base + "/" + suffix, headers: { ...gmHeaders, "idempotency-key": `spell-${className}-${level}-${suffix}` }, payload
        });
        const review = await post("rules-preview", request);
        expect(review.json().status, review.body).toBe("ready");
        const plan = review.json().details.spellAdvancement as Dnd5eSrdSpellAdvancementPlan;
        expect(plan).toMatchObject({ alwaysPreparedSpellIds: [id], materializedSpellIds: [...choices, id] });
        expect(dnd5eSrdSpellAdvancementPlanFromValue({ ...plan, alwaysPreparedSpellIds: [] })).toBeUndefined();
        const changed = structuredClone(plan);
        changed.spellGrants.at(-1)!.itemData.freeCastResource = "gift";
        expect(dnd5eSrdSpellAdvancementPlanFromValue(changed)).toBeUndefined();
        const payload = { preparedPreviewKey: review.json().preparation.preparedPreviewKey, expectedUpdatedAt: actor.updatedAt };
        const commit = await post("advance", payload);
        expect(commit.statusCode, commit.body).toBe(200);
        expect((await post("advance", payload)).json()).toEqual(commit.json());
        expect(actor.data.spellcasting).toMatchObject({ alwaysPreparedSpells: [id], preparedSpellsByClass: { [className]: choices } });
        const spells = actorSpells(store, actor);
        expect(spells.find((spell) => spell.id === other.id)).toEqual(original);
        const grants = spells.filter((spell) => spell.data.compendiumId === id && spell.id !== other.id);
        expect(grants).toHaveLength(1);
        const grant = grants[0]!;
        if (level === 1) grant.name = "My spell";
        else expect(grant.name).toBe("My spell");
        expect(grant.data).toMatchObject({
          spellcastingAbility: "wisdom", prepared: true, alwaysPrepared: true, preparedForClass: className,
          spellSources: [{ kind: "class", className, selection: "always-prepared", selectedAtLevel: 1 }]
        });
        const roll = dnd5eSrdActionRolls(actor, spells).find((action) => action.id.startsWith("spell-" + grant.id + "-"))!;
        const options = className === "Ranger" ? { useFreeResource: true } : { ritualCast: true };
        const cast = useDnd5eSrdAction(actor, spells, roll.id, options);
        expect(cast.data.spellSlots).toEqual(actor.data.spellSlots);
        if (className === "Ranger") expect(cast.consumed).toMatchObject([{ key: "favoredEnemy", amount: 1, remaining: 1 }]);
        else expect(cast).toMatchObject({ ritualCast: true, consumed: [] });
      }
    } finally {
      await app.close();
    }
  });

  it("keeps a single Hunter’s Mark when a quick-start Ranger with an untagged starter advances", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const headers = (key: string) => ({ ...gmHeaders, "idempotency-key": key });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: headers("quick-ranger"),
        payload: { templateId: "ranger", name: "Fern" } });
      const actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
      const spell = spellByEntryId(store, actor, "hunters-mark")!;
      expect(spell.data).toMatchObject({ alwaysPrepared: true, freeCastResource: "favoredEnemy" });
      // Recreate the original template data before class tags were recorded.
      spell.data = { ...dnd5eSrdCompendiumEntry("hunters-mark")!.data, compendiumId: "hunters-mark", quantity: 1 };
      const review = await app.inject({ method: "POST", url: base + "/rules-preview", headers: headers("legacy-ranger-review"),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed", weaponMasteryChoices: ["longbow", "shortsword"],
          classPreparedSpellChoices: ["alarm", "cure-wounds", "goodberry"] } });
      expect(review.json().status, review.body).toBe("ready");
      const result = await app.inject({ method: "POST", url: base + "/advance", headers: headers("legacy-ranger-commit"),
        payload: { preparedPreviewKey: "legacy-ranger-review", expectedUpdatedAt: actor.updatedAt } });
      expect(result.statusCode, result.body).toBe(200);
      const marks = actorSpells(store, actor).filter((item) => item.data.compendiumId === "hunters-mark");
      expect(marks).toMatchObject([{ id: spell.id, data: { alwaysPrepared: true, prepared: true, freeCastResource: "favoredEnemy" } }]);
    } finally {
      await app.close();
    }
  });

  it("materializes six spellbook spells and four prepared spells on Fighter to Wizard entry", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const wizardSpellIds = dnd5eSrdCompendium().flatMap((entry) => {
        const classes = Array.isArray(entry.data.classes) ? entry.data.classes : [];
        return entry.type === "spell" && entry.data.level === 1 && classes.some((value) => typeof value === "string" && value.toLowerCase() === "wizard") ? [entry.id] : [];
      }).slice(0, 6);
      const fighter: Actor = {
        id: "act_spell_path_fighter_wizard",
        campaignId: "camp_demo",
        systemId: "dnd-5e-srd",
        ownerUserId: "usr_demo_player",
        type: "character",
        name: "Fighter Wizard Entry",
        data: {
          class: "Fighter",
          level: 1,
          attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 14, wisdom: 10, charisma: 8 },
          hp: { current: 12, max: 12 },
          hitDice: { current: 1, max: 1, size: "d10" }
        },
        permissions: {},
        createdAt: "2026-07-17T00:00:00.000Z",
        updatedAt: "2026-07-17T00:00:00.000Z"
      };
      store.state.actors.push(fighter);
      const base = `/api/v1/campaigns/${fighter.campaignId}/systems/${fighter.systemId}/actors/${fighter.id}`;
      const preview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-fighter-wizard-preview" },
        payload: {
          operation: "advancement",
          className: "Wizard",
          hitPointMode: "fixed",
          prepare: true,
          wizardSpellbookAdditions: wizardSpellIds,
          classPreparedSpellChoices: wizardSpellIds.slice(0, 4)
        }
      });
      expect(preview.statusCode, preview.body).toBe(200);
      const plan = preview.json();
      expect(plan.status, JSON.stringify(plan.blockers)).toBe("ready");
      expect(plan.details.spellAdvancement).toEqual(expect.objectContaining({ className: "Wizard", classLevel: 1, wizardSpellbookAdditions: wizardSpellIds, preparedSpellCapacity: 4 }));

      const commit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-fighter-wizard-commit" },
        payload: { preparedPreviewKey: plan.preparation.preparedPreviewKey, expectedUpdatedAt: plan.preparation.actorUpdatedAt }
      });
      expect(commit.statusCode, commit.body).toBe(200);
      const advanced = commit.json().actor as Actor;
      expect((advanced.data.spellcasting as Record<string, unknown>).spellbookSpells).toEqual(wizardSpellIds);
      expect((advanced.data.spellcasting as Record<string, unknown>).preparedSpellsByClass).toEqual(expect.objectContaining({ Wizard: wizardSpellIds.slice(0, 4) }));
      expect(wizardSpellIds.map((entryId) => spellByEntryId(store, advanced, entryId)).every(Boolean)).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("materializes a Cleric's complete canonical prepared list with provenance", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: { ...gmHeaders, "idempotency-key": "spell-adv-cleric-create" }, payload: clericCreation });
      let actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
      const preview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-cleric-preview" },
        payload: { operation: "advancement", hitPointMode: "fixed", prepare: true, classPreparedSpellChoices: ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt"] }
      });
      expect(preview.statusCode).toBe(200);
      const plan = preview.json();
      expect(plan.status, JSON.stringify(plan.blockers)).toBe("ready");
      expect(plan.details.spellAdvancement).toEqual(expect.objectContaining({ className: "Cleric", classLevel: 2, preparedSpellCapacity: 5, wizardSpellbookAdditions: [] }));
      const commit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-cleric-commit" },
        payload: { preparedPreviewKey: plan.preparation.preparedPreviewKey, expectedUpdatedAt: plan.preparation.actorUpdatedAt }
      });
      expect(commit.statusCode, commit.body).toBe(200);
      actor = commit.json().actor as Actor;
      expect(actor.data.spellcasting).toEqual(expect.objectContaining({ preparedSpellCapacity: 5, preparedSpellCapacityLevel: 2, preparedSpells: ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt"] }));
      const guidingBolt = spellByEntryId(store, actor, "guiding-bolt")!;
      expect(guidingBolt.data).toEqual(expect.objectContaining({ prepared: true, classSpell: true, compendiumProvenance: expect.objectContaining({ contentVersion: "5.2.1" }) }));
      expect(guidingBolt.data.spellSources).toContainEqual(expect.objectContaining({ kind: "class", className: "Cleric", selection: "prepared", selectedAtLevel: 2, spellcastingAbility: "wisdom", acquisitionMode: "prepared-long-rest" }));
    } finally {
      await app.close();
    }
  });

  it("repairs a legacy starter Wizard on explicit review, keeping Shield and both ordinary additions", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const headers = (key: string) => ({ ...gmHeaders, "idempotency-key": key });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: headers("create-legacy-wizard"),
        payload: { templateId: "wizard", name: "Legacy Wizard" } });
      expect(created.statusCode, created.body).toBe(200);
      const actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
      const catalog = await app.inject({ method: "GET", url: base + "/advancement", headers: gmHeaders });
      expect(catalog.statusCode, catalog.body).toBe(200);
      expect(catalog.json().spellAdvancement.paths).toContainEqual(expect.objectContaining({
        className: "Wizard", nextClassLevel: 2, spellbookAdditions: 2,
        wizardBook: { spellIds: ["shield"], recovery: { count: 5, maxSpellLevel: 1 } },
      }));
      const shield = spellByEntryId(store, actor, "shield")!;
      const before = structuredClone(actorSpells(store, actor));
      const recover = ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile"];
      const learn = ["disguise-self", "find-familiar"];
      const prepared = ["shield", "alarm", "burning-hands", ...learn];
      const preview = (key: string, wizardSpellbookRecovery?: string[]) => app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers(key),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed", wizardSpellbookRecovery,
          wizardSpellbookAdditions: learn, classPreparedSpellChoices: prepared },
      });
      const invalid = await preview("bad-book", [...recover.slice(0, 4), "shield"]);
      expect(invalid.json().blockers).toContainEqual(expect.objectContaining({ path: "/wizardSpellbookRecovery/4" }));
      expect(store.state.pendingAdvancements).toHaveLength(0);
      const review = await preview("restore-book", recover);
      expect(review.statusCode, review.body).toBe(200);
      expect(review.json()).toMatchObject({
        status: "ready", preparation: { request: { wizardSpellbookRecovery: recover } },
        details: { spellAdvancement: { wizardSpellbookRecovery: recover, wizardSpellbookAdditions: learn,
          resultingSpellbookSpellIds: ["shield", ...recover, ...learn] } },
      });
      expect(actorSpells(store, actor)).toEqual(before);
      const commit = (key: string, preparedPreviewKey: string) => app.inject({
        method: "POST", url: base + "/advance", headers: headers(key),
        payload: { preparedPreviewKey, expectedUpdatedAt: actor.updatedAt },
      });
      shield.updatedAt = new Date(Date.parse(shield.updatedAt) + 100).toISOString();
      expect((await commit("stale-commit", "restore-book")).statusCode).toBe(409);
      expect(actorSpells(store, actor)).toHaveLength(before.length);
      expect((await preview("restore-again", recover)).json().status).toBe("ready");
      const result = await commit("finish-restoring", "restore-again");
      expect(result.statusCode, result.body).toBe(200);
      expect((await commit("finish-restoring", "restore-again")).json()).toEqual(result.json());
      expect(result.json().actor.data).toMatchObject({
        level: 2, spellcasting: { spellbookSpells: ["shield", ...recover, ...learn], preparedSpells: prepared },
      });
      const book = actorSpells(store, actor).filter(({ data }) => data.inSpellbook);
      expect(book).toHaveLength(8);
      expect(spellByEntryId(store, actor, "shield")?.id).toBe(shield.id);
      expect(book.filter(({ data }) => data.prepared)).toHaveLength(5);
    } finally {
      await app.close();
    }
  });

  it("keeps a Druid's automatic Speak with Animals separate from a Warlock choice", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const headers = (key: string) => ({ ...gmHeaders, "idempotency-key": key });
    try {
      const create = await app.inject({ method: "POST", url: characterRoute, headers: headers("druid-creation"), payload: {
        creationMode: "level-one-srd", templateId: "druid", name: "Ash", ownerUserId: "usr_demo_player",
        backgroundId: "criminal", speciesId: "orc", abilityScoreMethod: "standard-array",
        standardArrayAssignment: { strength: 8, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 15, charisma: 13 },
        abilityScoreIncreases: { dexterity: 2, constitution: 1 }, classSkillProficiencies: ["animal-handling", "medicine"],
        originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [], weaponMasteryChoices: [],
        classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", primalOrder: "warden",
        classCantripChoices: ["guidance", "produce-flame"], classPreparedSpellChoices: ["cure-wounds", "entangle", "faerie-fire", "goodberry"]
      } });
      expect(create.statusCode, create.body).toBe(200);
      const actor = create.json().actor as Actor;
      const spell = "speak-with-animals";
      const original = structuredClone(spellByEntryId(store, actor, spell)!);
      expect(actor.data.spellcasting).toMatchObject({ alwaysPreparedSpells: [spell] });
      const url = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + actor.id;
      const catalog = await app.inject({ method: "GET", url: url + "/advancement", headers: gmHeaders });
      const path = (name: string) => catalog.json().spellAdvancement.paths.find((entry: { className: string }) => entry.className === name);
      expect(path("Warlock").alwaysPreparedSpellIds).toEqual([]);
      expect(path("Druid").alwaysPreparedSpellIds).toContain(spell);
      const review = await app.inject({ method: "POST", url: url + "/rules-preview", headers: headers("warlock-review"),
        payload: { operation: "advancement", prepare: true, className: "Warlock", hitPointMode: "fixed",
          classCantripChoices: ["eldritch-blast", "prestidigitation"], classPreparedSpellChoices: [spell, "hex"] }
      });
      expect(review.json().status, JSON.stringify(review.json().blockers)).toBe("ready");
      const commit = await app.inject({ method: "POST", url: url + "/advance", headers: headers("warlock-commit"),
        payload: { preparedPreviewKey: "warlock-review", expectedUpdatedAt: actor.updatedAt } });
      expect(commit.statusCode, commit.body).toBe(200);
      const copies = actorSpells(store, actor).filter((item) => item.data.compendiumId === spell);
      expect(copies).toHaveLength(2);
      expect(copies).toContainEqual(original);
      expect(copies.find((item) => item.data.spellcastingClass === "Warlock")?.data).toMatchObject({
        prepared: true, alwaysPrepared: false, spellcastingAbility: "charisma"
      });
    } finally { await app.close(); }
  });

  it("keeps a Sorcerer spell prepared when the Wizard copy unlocks a matching Intelligence lineage use", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const ray = "ray-of-sickness";
      const { elfLineage, elfCantrip, ...base } = wizardCreation;
      const post = (url: string, key: string, payload: Record<string, unknown>) => app.inject({
        method: "POST", url, headers: { ...gmHeaders, "idempotency-key": key }, payload
      });
      const create = await post(characterRoute, "create-merged-legacy", {
        ...base, speciesId: "tiefling", tieflingLegacy: "abyssal", abilityScoreMethod: "standard-array",
        standardArrayAssignment: { strength: 8, dexterity: 12, constitution: 14, intelligence: 15, wisdom: 10, charisma: 13 },
        wizardSpellbookChoices: ["alarm", ray, "charm-person", "detect-magic", "magic-missile", "shield"],
        classPreparedSpellChoices: [ray, "detect-magic", "magic-missile", "shield"]
      });
      expect(create.statusCode, create.body).toBe(200);
      let actor = create.json().actor as Actor;
      const url = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + actor.id;
      const rays = () => actorSpells(store, actor).filter((item) => item.data.compendiumId === ray);
      expect(rays()).toMatchObject([{ data: { classSpell: true, speciesSpell: true, spellcastingClass: "Wizard",
        spellcastingAbility: "intelligence", minimumCharacterLevel: 3 } }]);
      for (const level of [1, 2]) {
        if (level === 2) {
          const catalog = await app.inject({ method: "GET", url: url + "/advancement", headers: gmHeaders });
          const path = (name: string) => catalog.json().spellAdvancement.paths.find((entry: { className: string }) => entry.className === name);
          expect(path("Wizard").alwaysPreparedSpellIds).toContain(ray);
          expect(path("Sorcerer").currentPreparedSpellIds).toContain(ray);
          expect(path("Sorcerer").alwaysPreparedSpellIds ?? []).not.toContain(ray);
        }
        const key = "sorcerer-level-" + level;
        const review = await post(url + "/rules-preview", key, {
          operation: "advancement", prepare: true, className: "Sorcerer", hitPointMode: "fixed",
          ...(level === 1 && { classCantripChoices: ["light", "acid-splash", "message", "minor-illusion"] }),
          classPreparedSpellChoices: level === 1 ? [ray, "sleep"] : [ray, "sleep", "magic-missile", "shield"]
        });
        expect(review.json().status, review.body).toBe("ready");
        const commit = await post(url + "/advance", "commit-" + key, { preparedPreviewKey: key, expectedUpdatedAt: actor.updatedAt });
        expect(commit.statusCode, commit.body).toBe(200);
        actor = commit.json().actor;
        expect(rays()).toHaveLength(2);
        expect(rays().find((item) => item.data.spellcastingClass === "Sorcerer")?.data).toMatchObject({
          spellcastingAbility: "charisma", prepared: true, alwaysPrepared: false
        });
      }
      const casts = dnd5eSrdActionRolls(actor, rays()).filter((roll) => roll.id.endsWith("-attack"));
      expect(casts.find((roll) => roll.metadata?.ability === "intelligence")?.metadata?.freeCastResource).toBe("tieflingLegacyLevel3");
      expect(casts.find((roll) => roll.metadata?.ability === "charisma")?.formula).toBe("1d20+3");
      expect(casts.find((roll) => roll.metadata?.ability === "charisma")?.metadata?.freeCastResource).toBeUndefined();
    } finally { await app.close(); }
  });

  it("keeps separate Magic Initiate, lineage and Wizard copies through the level that unlocks the lineage", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const { elfLineage, elfCantrip, ...base } = wizardCreation;
      const create = await app.inject({ method: "POST", url: characterRoute, headers: { ...gmHeaders, "idempotency-key": "create-origins" },
        payload: { ...base, speciesId: "tiefling", tieflingLegacy: "abyssal", speciesSpellcastingAbility: "wisdom",
          backgroundMagicInitiateSpell: "ray-of-sickness", backgroundMagicInitiateAbility: "charisma" } });
      expect(create.statusCode, create.body).toBe(200);
      let actor = create.json().actor as Actor;
      const url = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + actor.id;
      const rays = () => actorSpells(store, actor).filter((item) => item.data.compendiumId === "ray-of-sickness");
      expect(rays().map((spell) => spell.data.spellcastingAbility)).toEqual(["charisma", "wisdom"]);
      const originals = structuredClone(rays());
      const prepared = [...wizardCreation.classPreparedSpellChoices, "ray-of-sickness"];
      for (const level of [2, 3]) {
        const catalog = await app.inject({ method: "GET", url: url + "/advancement", headers: gmHeaders });
        const path = catalog.json().spellAdvancement.paths.find((entry: { className: string }) => entry.className === "Wizard");
        expect(path.alwaysPreparedSpellIds ?? []).not.toContain("ray-of-sickness");
        if (level === 3) expect(path.currentPreparedSpellIds).toContain("ray-of-sickness");
        const id = "learn-origins-" + level;
        const preview = await app.inject({ method: "POST", url: url + "/rules-preview", headers: { ...gmHeaders, "idempotency-key": id },
          payload: { operation: "advancement", hitPointMode: "fixed", className: "Wizard", prepare: true,
            ...(level === 3 && { subclassId: "evoker" }),
            wizardSpellbookAdditions: level === 2 ? ["ray-of-sickness", "find-familiar"] : ["scorching-ray", "web"],
            classPreparedSpellChoices: level === 2 ? prepared : [...prepared, "web"] } });
        expect(preview.json().status, preview.body).toBe("ready");
        const commit = await app.inject({ method: "POST", url: url + "/advance", headers: { ...gmHeaders, "idempotency-key": "commit-" + id },
          payload: { preparedPreviewKey: id, expectedUpdatedAt: actor.updatedAt } });
        expect(commit.statusCode, commit.body).toBe(200);
        actor = commit.json().actor;
        expect(rays().filter((item) => !item.data.classSpell)).toEqual(originals);
        expect(rays().filter((item) => item.data.classSpell)).toMatchObject([
          { data: { spellcastingAbility: "intelligence", prepared: true, alwaysPrepared: false, inSpellbook: true } }
        ]);
      }
      const casts = dnd5eSrdActionRolls(actor, rays()).filter((roll) => roll.id.endsWith("-attack"));
      expect(casts.map((roll) => roll.metadata?.ability).sort()).toEqual(["charisma", "intelligence", "wisdom"]);
      expect(casts.flatMap((roll) => roll.metadata?.freeCastResource ?? []).sort()).toEqual(["backgroundMagicInitiate", "tieflingLegacyLevel3"]);
    } finally { await app.close(); }
  });

  it("atomically learns canonical Wizard spells and fills the prepared list through level 3", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: { ...gmHeaders, "idempotency-key": "spell-adv-create" }, payload: wizardCreation });
      expect(created.statusCode).toBe(200);
      let actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;

      const levelTwoPreview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-preview-2" },
        payload: {
          operation: "advancement",
          optionId: "level-up",
          hitPointMode: "fixed",
          prepare: true,
          wizardSpellbookAdditions: ["disguise-self", "find-familiar"],
          classPreparedSpellChoices: ["alarm", "burning-hands", "charm-person", "magic-missile", "shield"]
        }
      });
      expect(levelTwoPreview.statusCode).toBe(200);
      const levelTwoPlan = levelTwoPreview.json();
      expect(levelTwoPlan.status, JSON.stringify(levelTwoPlan.blockers)).toBe("ready");
      expect(levelTwoPlan.preparation.itemUpdatedAt).toEqual(Object.fromEntries(actorSpells(store, actor).map((item) => [item.id, item.updatedAt])));
      expect(levelTwoPlan.details.spellAdvancement).toEqual(expect.objectContaining({ className: "Wizard", classLevel: 2, maxSpellLevel: 1, preparedSpellCapacity: 5 }));

      const levelTwoCommit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-commit-2" },
        payload: { preparedPreviewKey: levelTwoPlan.preparation.preparedPreviewKey, expectedUpdatedAt: levelTwoPlan.preparation.actorUpdatedAt }
      });
      expect(levelTwoCommit.statusCode, levelTwoCommit.body).toBe(200);
      actor = levelTwoCommit.json().actor as Actor;
      expect(actor.data.level).toBe(2);
      expect(actor.data.spellcasting).toEqual(expect.objectContaining({
        preparedSpellCapacity: 5,
        preparedSpellCapacityLevel: 2,
        preparedSpells: ["alarm", "burning-hands", "charm-person", "magic-missile", "shield"],
        spellbookSpells: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield", "disguise-self", "find-familiar"]
      }));
      for (const entryId of ["disguise-self", "find-familiar"]) {
        const item = spellByEntryId(store, actor, entryId)!;
        expect(item).toBeDefined();
        expect(item.data).toEqual(expect.objectContaining({ compendiumId: entryId, classSpell: true, inSpellbook: true, compendiumProvenance: expect.objectContaining({ rulesVersion: "SRD 5.2.1", contentVersion: "5.2.1" }) }));
        expect(item.data.spellSources).toContainEqual(expect.objectContaining({ kind: "class", className: "Wizard", selection: "spellbook", selectedAtLevel: 2, spellcastingAbility: "intelligence", acquisitionMode: "spellbook" }));
      }

      const levelThreePreview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-preview-3" },
        payload: {
          operation: "advancement",
          optionId: "level-up",
          hitPointMode: "fixed",
          subclassId: "evoker",
          prepare: true,
          wizardSpellbookAdditions: ["scorching-ray", "web"],
          classPreparedSpellChoices: ["burning-hands", "magic-missile", "shield", "disguise-self", "scorching-ray", "web"]
        }
      });
      expect(levelThreePreview.statusCode).toBe(200);
      const levelThreePlan = levelThreePreview.json();
      expect(levelThreePlan.status, JSON.stringify(levelThreePlan.blockers)).toBe("ready");
      expect(levelThreePlan.details.spellAdvancement).toEqual(expect.objectContaining({ classLevel: 3, maxSpellLevel: 2, preparedSpellCapacity: 6 }));

      const levelThreeCommit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-commit-3" },
        payload: { preparedPreviewKey: levelThreePlan.preparation.preparedPreviewKey, expectedUpdatedAt: levelThreePlan.preparation.actorUpdatedAt }
      });
      expect(levelThreeCommit.statusCode, levelThreeCommit.body).toBe(200);
      actor = levelThreeCommit.json().actor as Actor;
      const spellcasting = actor.data.spellcasting as Record<string, unknown>;
      expect(actor.data).toEqual(expect.objectContaining({ level: 3, subclass: "Evoker", subclasses: expect.objectContaining({ Wizard: "evoker" }) }));
      expect(spellcasting.preparedSpellCapacity).toBe(6);
      expect(spellcasting.preparedSpells).toEqual(["burning-hands", "magic-missile", "shield", "disguise-self", "scorching-ray", "web"]);
      expect(spellcasting.spellbookSpells).toHaveLength(10);
      for (const entryId of ["scorching-ray", "web"]) {
        const item = spellByEntryId(store, actor, entryId)!;
        expect(item.data).toEqual(expect.objectContaining({ level: 2, prepared: true, inSpellbook: true, compendiumProvenance: expect.objectContaining({ sourceKind: "srd" }) }));
        expect(item.data.spellSources).toContainEqual(expect.objectContaining({ kind: "class", className: "Wizard", selection: "spellbook", selectedAtLevel: 3, spellcastingAbility: "intelligence", acquisitionMode: "spellbook" }));
      }
      expect(store.state.auditLogs).toContainEqual(expect.objectContaining({ action: "system.actor.advance", targetId: actor.id, after: expect.objectContaining({ spellAdvancement: expect.objectContaining({ className: "Wizard", classLevel: 3 }) }) }));
    } finally {
      await app.close();
    }
  });

  it("publishes and commits reviewed spell grants for every SRD casting path and preserves them through archive reload", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const castingClasses = ["Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"] as const;
    const expectedActorIds: string[] = [];
    try {
      for (const className of castingClasses) {
        const template = dnd5eSrdCharacterTemplate(className.toLowerCase());
        const profile = dnd5eSrdSpellcastingClassProfile(className, 2);
        if (!template || !profile) throw new Error(`Missing ${className} spell advancement fixture`);
        const id = `act_spell_path_${className.toLowerCase()}`;
        expectedActorIds.push(id);
        const eligibleSpellIds = dnd5eSrdCompendium().flatMap((entry) => {
          const classes = Array.isArray(entry.data.classes) ? entry.data.classes : [];
          return entry.type === "spell" && entry.data.level === 1 && classes.some((candidate) => typeof candidate === "string" && candidate.toLowerCase() === className.toLowerCase()) ? [entry.id] : [];
        });
        expect(eligibleSpellIds.length, `${className} level-one catalog`).toBeGreaterThanOrEqual(profile.preparedSpellCapacity + profile.spellbookAdditions);
        const initialSpellbook = className === "Wizard" ? eligibleSpellIds.slice(0, 6) : [];
        const wizardSpellbookAdditions = className === "Wizard" ? eligibleSpellIds.slice(6, 8) : [];
        const resultingSpellbook = [...initialSpellbook, ...wizardSpellbookAdditions];
        const classPreparedSpellChoices = (className === "Wizard" ? resultingSpellbook : eligibleSpellIds).slice(0, profile.preparedSpellCapacity);
        const actor: Actor = {
          id,
          campaignId: "camp_demo",
          systemId: "dnd-5e-srd",
          ownerUserId: "usr_demo_player",
          type: "character",
          name: `${className} Spell Path`,
          data: {
            ...structuredClone(template.data),
            class: className,
            level: 1,
            ...(className === "Wizard" ? {
              spellcasting: {
                ...(typeof template.data.spellcasting === "object" && template.data.spellcasting ? structuredClone(template.data.spellcasting) : {}),
                spellbookSpells: initialSpellbook
              }
            } : {})
          },
          permissions: {},
          createdAt: "2026-07-17T00:00:00.000Z",
          updatedAt: "2026-07-17T00:00:00.000Z"
        };
        store.state.actors.push(actor);
        const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;

        const catalogResponse = await app.inject({ method: "GET", url: `${base}/advancement`, headers: gmHeaders });
        expect(catalogResponse.statusCode, catalogResponse.body).toBe(200);
        const catalog = catalogResponse.json();
        const catalogPath = catalog.spellAdvancement.paths.find((path: { className: string }) => path.className === className);
        expect(catalogPath).toEqual(expect.objectContaining({
          className,
          nextClassLevel: 2,
          spellcastingAbility: profile.spellcastingAbility,
          acquisitionMode: profile.acquisitionMode,
          maxSpellLevel: profile.maxSpellLevel,
          preparedSpellCapacity: profile.preparedSpellCapacity,
          spellbookAdditions: profile.spellbookAdditions,
          eligibleSpells: expect.arrayContaining([expect.objectContaining({ id: eligibleSpellIds[0], level: 1, classes: expect.arrayContaining([className.toLowerCase()]), source: expect.any(String) })])
        }));

        const preview = await app.inject({
          method: "POST",
          url: `${base}/rules-preview`,
          headers: { ...gmHeaders, "idempotency-key": `spell-path-${className.toLowerCase()}-preview` },
          payload: {
            operation: "advancement",
            hitPointMode: "fixed",
            prepare: true,
            classPreparedSpellChoices,
            ...(catalog.weaponMastery?.requiresSelection ? { weaponMasteryChoices: catalog.weaponMastery.options.slice(0, catalog.weaponMastery.requiredCount).map((option: { id: string }) => option.id) } : {}),
            ...(className === "Wizard" ? { wizardSpellbookAdditions } : {})
          }
        });
        expect(preview.statusCode, preview.body).toBe(200);
        const plan = preview.json();
        expect(plan.status, `${className}: ${JSON.stringify(plan.blockers)}`).toBe("ready");
        expect(plan.details.spellAdvancement).toEqual(expect.objectContaining({ className, spellcastingAbility: profile.spellcastingAbility, acquisitionMode: profile.acquisitionMode }));

        const commit = await app.inject({
          method: "POST",
          url: `${base}/advance`,
          headers: { ...gmHeaders, "idempotency-key": `spell-path-${className.toLowerCase()}-commit` },
          payload: { preparedPreviewKey: plan.preparation.preparedPreviewKey, expectedUpdatedAt: plan.preparation.actorUpdatedAt }
        });
        expect(commit.statusCode, `${className}: ${commit.body}`).toBe(200);
        const committedActor = commit.json().actor as Actor;
        expect(committedActor.data.level).toBe(2);
        for (const entryId of plan.details.spellAdvancement.materializedSpellIds as string[]) {
          const item = spellByEntryId(store, committedActor, entryId);
          expect(item?.data).toEqual(expect.objectContaining({
            classSpell: true,
            spellcastingClass: className,
            spellcastingAbility: profile.spellcastingAbility,
            acquisitionMode: profile.acquisitionMode,
            preparedForClass: className
          }));
          expect(item?.data.spellSources).toContainEqual(expect.objectContaining({
            kind: "class",
            className,
            selectedAtLevel: 2,
            spellcastingAbility: profile.spellcastingAbility,
            acquisitionMode: profile.acquisitionMode
          }));
        }
      }

      const exported = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers: gmHeaders });
      expect(exported.statusCode, exported.body).toBe(200);
      const targetState: EngineState = emptyState();
      targetState.users.push({ id: "usr_demo_gm", displayName: "Archive GM", createdAt: "2026-07-17T00:00:00.000Z", updatedAt: "2026-07-17T00:00:00.000Z" });
      const targetStore = new MemoryStateStore(targetState);
      const targetApp = await buildApp({ store: targetStore });
      try {
        const imported = await targetApp.inject({ method: "POST", url: "/api/v1/import/campaign", headers: gmHeaders, payload: exported.json() });
        expect(imported.statusCode, imported.body).toBe(200);
        for (const actorId of expectedActorIds) {
          const reloadedActor = targetStore.state.actors.find((candidate) => candidate.id === actorId);
          expect(reloadedActor?.data.level).toBe(2);
          const className = String(reloadedActor?.data.class);
          const profile = dnd5eSrdSpellcastingClassProfile(className, 2)!;
          const reloadedClassSpells = targetStore.state.items.filter((item) => item.actorId === actorId && item.type === "spell" && item.data.classSpell === true);
          expect(reloadedClassSpells.length, `${className} archived spells`).toBeGreaterThan(0);
          expect(reloadedClassSpells[0]?.data).toEqual(expect.objectContaining({ spellcastingClass: className, spellcastingAbility: profile.spellcastingAbility, acquisitionMode: profile.acquisitionMode }));
        }
      } finally {
        await targetApp.close();
      }
    } finally {
      await app.close();
    }
  }, 60_000);

  it("blocks forged choices and rejects a stale spell item before any advancement write", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({ method: "POST", url: characterRoute, headers: { ...gmHeaders, "idempotency-key": "spell-adv-stale-create" }, payload: { ...wizardCreation, name: "Stale Spell Wizard" } });
      const actor = created.json().actor as Actor;
      const base = `/api/v1/campaigns/${actor.campaignId}/systems/${actor.systemId}/actors/${actor.id}`;
      const beforeItems = actorSpells(store, actor).map((item) => ({ id: item.id, entryId: item.data.compendiumId, data: structuredClone(item.data) }));

      const forged = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-forged" },
        payload: {
          operation: "advancement",
          hitPointMode: "fixed",
          prepare: true,
          wizardSpellbookAdditions: ["alarm", "web"],
          classPreparedSpellChoices: ["detect-magic", "guiding-bolt", "alarm", "shield", "charm-person"]
        }
      });
      expect(forged.statusCode).toBe(200);
      expect(forged.json().status).toBe("blocked");
      expect(forged.json().blockers).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "rules.spell_already_known" }),
        expect.objectContaining({ code: "rules.spell_level_unavailable" }),
        expect.objectContaining({ code: "rules.outside_class_list" })
      ]));
      expect((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.level)).toBe(1);

      const preview = await app.inject({
        method: "POST",
        url: `${base}/rules-preview`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-stale-preview" },
        payload: {
          operation: "advancement",
          hitPointMode: "fixed",
          prepare: true,
          wizardSpellbookAdditions: ["disguise-self", "find-familiar"],
          classPreparedSpellChoices: ["alarm", "burning-hands", "charm-person", "magic-missile", "shield"]
        }
      });
      expect(preview.json().status, JSON.stringify(preview.json().blockers)).toBe("ready");
      const plan = preview.json();
      const changedSpell = actorSpells(store, actor)[0]!;
      changedSpell.updatedAt = "2099-01-01T00:00:00.000Z";

      const commit = await app.inject({
        method: "POST",
        url: `${base}/advance`,
        headers: { ...gmHeaders, "idempotency-key": "spell-adv-stale-commit" },
        payload: { preparedPreviewKey: plan.preparation.preparedPreviewKey, expectedUpdatedAt: plan.preparation.actorUpdatedAt }
      });
      expect(commit.statusCode).toBe(409);
      expect(commit.json()).toEqual(expect.objectContaining({ code: "stale_write", resourceType: "item", resourceId: changedSpell.id }));
      const storedActor = store.state.actors.find((candidate) => candidate.id === actor.id)!;
      expect(storedActor.data.level).toBe(1);
      expect(spellByEntryId(store, storedActor, "disguise-self")).toBeUndefined();
      expect(spellByEntryId(store, storedActor, "find-familiar")).toBeUndefined();
      expect(actorSpells(store, storedActor).map((item) => item.id).sort()).toEqual(beforeItems.map((item) => item.id).sort());
      expect(store.state.auditLogs.some((entry) => entry.action === "system.actor.advance" && entry.targetId === actor.id)).toBe(false);
    } finally {
      await app.close();
    }
  });
});
