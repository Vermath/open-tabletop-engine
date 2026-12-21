import { createTimestamped, type Actor } from "@open-tabletop/core";
import type { CharacterProgression } from "@open-tabletop/api-contracts";
import { dnd5eSrdActionRolls, dnd5eSrdAdvancementSpells, dnd5eSrdWeaponMasteryEligibleWeaponIds } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const headers = (key: string) => ({ ...gm, "idempotency-key": key });
const base = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/act_progression";

function addHero(store: MemoryStateStore, data: Actor["data"] = {}): Actor {
  const actor: Actor = createTimestamped("act", {
    id: "act_progression", campaignId: "camp_demo", systemId: "dnd-5e-srd",
    type: "character", name: "Ember", ownerUserId: "usr_demo_gm", permissions: {},
    data: {
      level: 1, class: "Fighter", classes: [{ className: "Fighter", level: 1 }],
      attributes: { strength: 14, dexterity: 14, constitution: 14, intelligence: 18, wisdom: 10, charisma: 14 },
      hp: { current: 12, max: 12 }, hitDice: { current: 1, max: 1, size: "d10" },
      skillProficiencies: ["athletics", "perception"], ...data,
    },
  });
  store.state.actors.push(actor);
  return actor;
}

describe("D&D class-aware planning and reviewed advancement", () => {
  it("cancels an obsolete review using the current sheet revision without committing it or reverting HP", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, { class: "Monk", classes: [{ className: "Monk", level: 1 }], hp: { current: 8, max: 12 } });
    const app = await buildApp({ store });
    try {
      const preparedPreviewKey = "before-hp-edit";
      const preview = await app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers(preparedPreviewKey),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed" },
      });
      expect(preview.json().status, preview.body).toBe("ready");
      const pending = preview.json().preparation.pendingAdvancement;
      const changed = await app.inject({
        method: "POST", url: base + "/combat-vitals", headers: headers("heal-after-review"),
        payload: { kind: "healing", amount: 1, expectedActorUpdatedAt: pending.actorUpdatedAt },
      });
      expect(changed.statusCode, changed.body).toBe(200);
      const updated = changed.json().actor as Actor;
      expect(updated.updatedAt).not.toBe(pending.actorUpdatedAt);
      const read = async () => (await app.inject({ method: "GET", url: base + "/advancement", headers: gm })).json().pendingAdvancement;
      expect(await read()).toEqual(pending);
      const advance = (key: string) => app.inject({
        method: "POST", url: base + "/advance", headers: headers(key),
        payload: { preparedPreviewKey, expectedUpdatedAt: updated.updatedAt },
      });
      const cancel = (key: string, expectedUpdatedAt: string, auth = gm) => app.inject({
        method: "DELETE", url: base + "/advancement/pending", headers: { ...headers(key), ...auth },
        payload: { pendingAdvancementId: pending.id, expectedUpdatedAt },
      });
      expect((await advance("advance-after-edit")).statusCode).toBe(409);
      expect((await cancel("cancel-other-seat", updated.updatedAt, player)).statusCode).toBe(403);
      const stale = await cancel("cancel-before-edit", pending.actorUpdatedAt);
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ expectedUpdatedAt: pending.actorUpdatedAt, currentUpdatedAt: updated.updatedAt });
      expect(await read()).toEqual(pending);
      const cancelled = await cancel("cancel-after-edit", updated.updatedAt);
      expect(cancelled.statusCode, cancelled.body).toBe(200);
      expect(cancelled.json()).toEqual({ cancelled: true, actorId: actor.id, pendingAdvancementId: pending.id });
      expect((await cancel("cancel-after-edit", updated.updatedAt)).json()).toEqual(cancelled.json());
      expect(await read()).toBeUndefined();
      expect((await advance("advance-after-cancel")).statusCode).toBe(409);
      expect(actor.updatedAt).toBe(updated.updatedAt);
      expect(actor.data).toMatchObject({ level: 1, hp: { current: 9, max: 12 } });
    } finally {
      await app.close();
    }
  });

  it("keeps a replacement review safe from a different tab on the same sheet revision", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, { class: "Monk", classes: [{ className: "Monk", level: 1 }] });
    const app = await buildApp({ store });
    try {
      const review = async (key: string) => {
        const response = await app.inject({
          method: "POST", url: base + "/rules-preview", headers: headers(key),
          payload: { operation: "advancement", prepare: true, hitPointMode: "fixed" },
        });
        expect(response.json().status, response.body).toBe("ready");
        return response.json().preparation.pendingAdvancement;
      };
      const first = await review("original-review");
      const second = await review("replacement-review");
      expect(second.id).not.toBe(first.id);
      expect(second.actorUpdatedAt).toBe(first.actorUpdatedAt);
      expect(await review("replacement-review")).toEqual(second);
      const removed = await app.inject({
        method: "DELETE", url: base + "/advancement/pending", headers: headers("old-cancel"),
        payload: { pendingAdvancementId: first.id, expectedUpdatedAt: actor.updatedAt },
      });
      expect(removed.statusCode).toBe(409);
      const advance = (preparedPreviewKey: string) => app.inject({
        method: "POST", url: base + "/advance", headers: headers("commit-" + preparedPreviewKey),
        payload: { preparedPreviewKey, expectedUpdatedAt: actor.updatedAt },
      });
      expect((await advance(first.preparedPreviewKey)).statusCode).toBe(409);
      expect(store.state.pendingAdvancements).toEqual([second]);
      const committed = await advance(second.preparedPreviewKey);
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json().actor.data.level).toBe(2);
      expect(store.state.pendingAdvancements).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("exposes the planner only on explicit private reads and offers a secondary class's feat choices", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, {
      level: 8, classes: [{ className: "Fighter", level: 5 }, { className: "Rogue", level: 3 }],
      subclasses: { Fighter: "champion", Rogue: "thief" },
      hitDice: { current: 8, max: 8, size: "d10" }, notes: "private-notes",
    });
    const app = await buildApp({ store });
    try {
      const read = (auth: typeof gm, query = "") => app.inject({ method: "GET", url: base + "/advancement" + query, headers: auth });
      const hidden = await read(player, "?include=progression");
      expect(hidden.statusCode).toBe(403);
      expect(hidden.body).not.toContain("progression");
      expect(hidden.body).not.toContain("skillPool");
      const normal = await read(gm);
      expect(normal.statusCode).toBe(200);
      expect(normal.json().progression).toBeUndefined();
      const before = structuredClone(actor);
      const planned = await read(gm, "?include=progression");
      expect(planned.statusCode, planned.body).toBe(200);
      expect(planned.body).not.toContain("private-notes");
      const model = planned.json().progression as CharacterProgression;
      expect(model.actorUpdatedAt).toBe(actor.updatedAt);
      expect(model.currentClasses).toContainEqual({ className: "Rogue", level: 3, subclassId: "thief" });
      expect(model.levels).toHaveLength(20);
      expect(model.classes.map((entry) => entry.name)).toHaveLength(12);
      expect(model.classes.find((entry) => entry.name === "Fighter")?.levels[10]?.attacks).toBe(3);
      expect(planned.json().multiclassOptions).toContainEqual(expect.objectContaining({
        className: "Rogue", nextClassLevel: 4, grantsFeat: true, feats: expect.arrayContaining([expect.objectContaining({ id: "ability-score-improvement" })]),
      }));
      expect(planned.json().multiclassOptions).toContainEqual(expect.objectContaining({
        className: "Cleric", eligible: false, reasons: ["Cleric requires Wisdom 13"],
      }));
      expect(actor).toEqual(before);
      expect(store.state.pendingAdvancements).toHaveLength(0);
      actor.data = { ...actor.data, level: 20, classes: [{ className: "Fighter", level: 20 }] };
      const maximum = await read(gm, "?include=progression");
      expect(maximum.statusCode, maximum.body).toBe(200);
      expect(maximum.json()).toMatchObject({ options: [], xp: { level: 20 } });
      expect(maximum.json()).not.toHaveProperty("nextClassLevel");
    } finally {
      await app.close();
    }
  });

  it("checks Expertise and Lore training against the current sheet, persists only reviewed choices, and records both", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, { class: "Bard", classes: [{ className: "Bard", level: 1 }] });
    const app = await buildApp({ store });
    try {
      const catalog = async () => {
        const read = await app.inject({ method: "GET", url: base + "/advancement?include=progression", headers: gm });
        expect(read.statusCode, read.body).toBe(200);
        expect(read.json().skillPool).toEqual(read.json().progression.skillPool);
        return read.json();
      };
      const spells = dnd5eSrdAdvancementSpells("Bard", 1).slice(0, 6).map(({ id }) => id);
      const prepare = (key: string, extra: Record<string, unknown>) => app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers(key),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed", className: "Bard", ...extra },
      });
      const commit = async (key: string) => {
        const payload = { preparedPreviewKey: key, expectedUpdatedAt: actor.updatedAt };
        const send = () => app.inject({ method: "POST", url: base + "/advance", headers: headers("commit-" + key), payload });
        const result = await send();
        expect(result.statusCode, result.body).toBe(200);
        expect((await send()).json()).toEqual(result.json());
      };
      const expertise = ["athletics", "perception"];
      expect((await catalog()).skillPool.proficient).toEqual(expertise);
      const invalid = await prepare("untrained", { classPreparedSpellChoices: spells.slice(0, 5), skillExpertiseChoices: ["stealth", "athletics"] });
      expect(invalid.json().blockers).toContainEqual(expect.objectContaining({ path: "/skillExpertiseChoices" }));
      expect(store.state.pendingAdvancements).toHaveLength(0);

      const second = await prepare("expertise", { skillExpertiseChoices: expertise, classPreparedSpellChoices: spells.slice(0, 5) });
      expect(second.json(), second.body).toMatchObject({ status: "ready", proposedData: { skillExpertise: expertise } });
      expect(actor.data.skillExpertise).toBeUndefined();
      expect((await catalog()).pendingAdvancement.request.skillExpertiseChoices).toEqual(expertise);
      await commit("expertise");
      expect((await catalog()).skillPool.proficient).toEqual([]);
      expect(actor.data.skillExpertise).toEqual(expertise);

      const bonus = ["arcana", "medicine", "stealth"];
      const third = await prepare("lore", { subclassId: "college-of-lore", bonusSkillChoices: bonus, classPreparedSpellChoices: spells });
      expect(third.json(), third.body).toMatchObject({ status: "ready", proposedData: { skillProficiencies: [...expertise, ...bonus] } });
      expect(actor.data.skillProficiencies).toEqual(expertise);
      await commit("lore");
      expect(actor.data).toMatchObject({ level: 3, skillExpertise: expertise, skillProficiencies: [...expertise, ...bonus] });
      expect((await catalog()).skillPool.proficient).toEqual(bonus);
      const history = store.state.characterHistories.find(({ actorId }) => actorId === actor.id);
      expect(history?.entries).toHaveLength(2);
      expect(history?.entries.flatMap(({ choices }) => choices)).toEqual(expect.arrayContaining([
        "Expertise · Athletics, Perception", "Proficiency · Stealth",
      ]));
    } finally {
      await app.close();
    }
  });

  it("reviews and learns a distinct Champion style once without replacing a creation style", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, {
      level: 6, classes: [{ className: "Fighter", level: 6 }], subclasses: { Fighter: "champion" },
      hitDice: { current: 6, max: 6, size: "d10" }, levelOneChoices: { fightingStyle: { id: "defense" } },
    });
    const app = await buildApp({ store });
    try {
      const learned = async () => {
        const read = await app.inject({ method: "GET", url: base + "/advancement?include=progression", headers: gm });
        expect(read.statusCode, read.body).toBe(200);
        return read.json().progression.learnedFightingStyles;
      };
      const preview = (fightingStyle: string) => app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers("review-" + fightingStyle),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed", fightingStyle,
          weaponMasteryChoices: dnd5eSrdWeaponMasteryEligibleWeaponIds("Fighter").slice(0, 4) },
      });
      expect(await learned()).toEqual(["defense"]);
      const repeat = await preview("defense");
      expect(repeat.statusCode, repeat.body).toBe(200);
      expect(repeat.json().blockers).toContainEqual(expect.objectContaining({ path: "/fightingStyle", message: expect.stringContaining("Archery") }));
      expect(store.state.pendingAdvancements).toHaveLength(0);
      const review = await preview("archery");
      expect(review.json(), review.body).toMatchObject({
        status: "ready", details: { fightingStyle: "archery" }, preparation: { request: { fightingStyle: "archery" } },
      });
      expect(actor.data.feats).toBeUndefined();
      const payload = { preparedPreviewKey: "review-archery", expectedUpdatedAt: actor.updatedAt };
      const commit = () => app.inject({ method: "POST", url: base + "/advance", headers: headers("commit-archery"), payload });
      const result = await commit();
      expect(result.statusCode, result.body).toBe(200);
      expect((await commit()).json()).toEqual(result.json());
      expect(actor.data.feats).toEqual(["fighting-style-archery"]);
      expect(actor.data.features).toContain("Fighting Style: Archery");
      const history = store.state.characterHistories.find(({ actorId }) => actorId === actor.id);
      expect(history?.entries).toHaveLength(1);
      expect(history?.entries[0]?.choices.filter((label) => label.includes("Archery"))).toEqual(["Fighting Style: Archery"]);
      expect(await learned()).toEqual(["archery", "defense"]);
    } finally {
      await app.close();
    }
  });

  it("prepares only a server Hit Die roll, using the attached class and keeping the same roll on retry", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store, {
      dnd5eCustomClasses: [{
        id: "campaign-item:anchor", name: "Anchor", type: "class",
        data: { customContentKind: "class", builderSchemaVersion: "1.0.0", hitDie: "d12", spellcastingProgression: "none",
          multiclassPrerequisites: [{ ability: "strength", minimum: 13 }] },
        provenance: { sourceKind: "user", systemId: "dnd-5e-srd" },
      }],
    });
    const app = await buildApp({ store });
    try {
      const preview = () => app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers("review-anchor"),
        payload: { operation: "advancement", prepare: true, className: "Anchor", hitPointMode: "roll", hitPointRoll: 1 },
      });
      const response = await preview();
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().status, response.body).toBe("ready");
      const { advancementRoll, request } = response.json().preparation;
      expect(advancementRoll).toMatchObject({ formula: "1d12", total: expect.any(Number) });
      expect(request.hitPointRoll).toBe(advancementRoll.total);
      expect((await preview()).json()).toEqual(response.json());
      expect(actor.data.level).toBe(1);
      const committed = await app.inject({
        method: "POST", url: base + "/advance", headers: headers("commit-anchor"),
        payload: { preparedPreviewKey: "review-anchor", expectedUpdatedAt: actor.updatedAt },
      });
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json().actor.data.hp.max).toBe(12 + advancementRoll.total + 2);
    } finally {
      await app.close();
    }
  });

  it("reviews optional new cantrips separately, then writes the exact free grants once for a second class", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store);
    const app = await buildApp({ store });
    const spells = () => store.state.items.filter((item) => item.actorId === actor.id && item.type === "spell");
    try {
      const catalog = await app.inject({ method: "GET", url: base + "/advancement", headers: gm });
      const wizard = catalog.json().spellAdvancement.paths.find((entry: { className: string }) => entry.className === "Wizard");
      expect(wizard.cantrips.additions).toBe(3);
      const choices: string[] = wizard.cantrips.options.slice(0, 3).map(({ id }: { id: string }) => id);
      const book = dnd5eSrdAdvancementSpells("Wizard", 1).slice(0, 6).map((entry) => entry.id);
      const requested = { operation: "advancement", prepare: true, hitPointMode: "fixed", className: "Wizard",
        wizardSpellbookAdditions: book, classPreparedSpellChoices: book.slice(0, 4) };
      const preview = (key: string, cantrips: string[]) => app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers(key), payload: { ...requested, classCantripChoices: cantrips },
      });
      const invalid = await preview("invalid-cantrip", [book[1]!, ...choices.slice(1)]);
      expect(invalid.statusCode, invalid.body).toBe(200);
      expect(invalid.json().blockers).toContainEqual(expect.objectContaining({ path: "/classCantripChoices" }));
      expect(store.state.pendingAdvancements).toHaveLength(0);
      const valid = await preview("valid-cantrip", choices);
      expect(valid.statusCode, valid.body).toBe(200);
      expect(valid.json().details.spellAdvancement).toMatchObject({ cantripIds: choices, resultingSpellbookSpellIds: book });
      expect(spells()).toHaveLength(0);
      const payload = { preparedPreviewKey: "valid-cantrip", expectedUpdatedAt: actor.updatedAt };
      const apply = () => app.inject({ method: "POST", url: base + "/advance", headers: headers("commit-cantrip"), payload });
      const result = await apply();
      expect(result.statusCode, result.body).toBe(200);
      expect((await apply()).json()).toEqual(result.json());
      expect(spells()).toHaveLength(9);
      expect(spells().filter((item) => item.data.inSpellbook)).toHaveLength(6);
      expect(actor.data.spellcasting).toMatchObject({ cantripsByClass: { Wizard: choices }, preparedSpellsByClass: { Wizard: book.slice(0, 4) } });
      for (const id of choices) {
        const item = spells().find((item) => item.data.compendiumId === id)!;
        expect(item.data).toMatchObject({
          level: 0, cantrip: true, known: true, alwaysPrepared: true, prepared: true, inSpellbook: false, preparationMode: "known",
          spellcastingAbility: "intelligence", spellSources: [{ className: "Wizard", selection: "cantrip", selectedAtLevel: 1 }],
        });
      }
    } finally {
      await app.close();
    }
  });

  it("keeps overlapping Bard and Wizard spells independently prepared and cast with their own abilities after a rest", async () => {
    const store = new MemoryStateStore();
    const actor = addHero(store);
    const app = await buildApp({ store });
    const spells = () => store.state.items.filter((item) => item.actorId === actor.id && item.type === "spell");
    const ids = (name: string, count: number) => dnd5eSrdAdvancementSpells(name, 1).filter((entry) => entry.id !== "charm-person").slice(0, count).map((entry) => entry.id);
    const advance = async (name: string, choices: Record<string, unknown>) => {
      const preview = await app.inject({
        method: "POST", url: base + "/rules-preview", headers: headers("preview-" + name),
        payload: { operation: "advancement", prepare: true, hitPointMode: "fixed", className: name, ...choices },
      });
      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json().status, preview.body).toBe("ready");
      const result = await app.inject({
        method: "POST", url: base + "/advance", headers: headers("commit-" + name),
        payload: { preparedPreviewKey: "preview-" + name, expectedUpdatedAt: actor.updatedAt },
      });
      expect(result.statusCode, result.body).toBe(200);
    };
    try {
      const catalog = await app.inject({ method: "GET", url: base + "/advancement", headers: gm });
      const bard = catalog.json().multiclassOptions.find((option: { className: string }) => option.className === "Bard");
      const bardList = ["charm-person", ...ids("Bard", 3)];
      await advance("Bard", {
        multiclassSkillId: bard.training.skillChoices[0], multiclassToolId: bard.training.toolChoices[0], classPreparedSpellChoices: bardList,
      });
      expect(actor.data.skillProficiencies).toContain(bard.training.skillChoices[0]);
      const first = spells().find((item) => item.data.compendiumId === "charm-person")!;
      const firstBefore = structuredClone(first);
      const wizardBook = [...ids("Wizard", 5), "charm-person"];
      await advance("Wizard", { wizardSpellbookAdditions: wizardBook, classPreparedSpellChoices: wizardBook.slice(0, 4) });
      expect(first).toEqual(firstBefore);
      const copies = spells().filter((item) => item.data.compendiumId === "charm-person");
      expect(copies).toHaveLength(2);
      const second = copies.find((item) => item.id !== first.id)!;
      expect(first.data).toMatchObject({ spellcastingAbility: "charisma", prepared: true, preparedForClass: "Bard" });
      expect(second.data).toMatchObject({ spellcastingAbility: "intelligence", prepared: false, preparedForClass: "Wizard", inSpellbook: true });
      const revisions = { expectedActorUpdatedAt: actor.updatedAt, expectedItemUpdatedAt: Object.fromEntries(spells().map((item) => [item.id, item.updatedAt])) };
      const selectedSpellIds = spells().filter((item) => item.id === second.id || (item.data.prepared && !(item.data.preparedForClass === "Wizard" && item.data.compendiumId === wizardBook[0]))).map((item) => item.id);
      const rest = await app.inject({
        method: "POST", url: base + "/spell-preparation/preview", headers: headers("rest-preview"),
        payload: { timing: "long-rest", selectedSpellIds, ...revisions },
      });
      expect(rest.statusCode, rest.body).toBe(200);
      expect(rest.json().status, rest.body).toBe("ready");
      const applied = await app.inject({
        method: "POST", url: base + "/spell-preparation/apply", headers: headers("rest-apply"),
        payload: { preparedPreviewKey: "rest-preview", ...revisions },
      });
      expect(applied.statusCode, applied.body).toBe(200);
      const lists = applied.json().actor.data.spellcasting.preparedSpellsByClass;
      expect(lists.Wizard.sort()).toEqual([...wizardBook.slice(1, 4), "charm-person"].sort());
      expect(lists.Bard.sort()).toEqual([...bardList].sort());
      const rolls = dnd5eSrdActionRolls(actor, spells());
      for (const [item, dc] of [[first, 12], [second, 14]] as const) {
        expect(rolls.find((roll) => roll.id === `spell-${item.id}-effect`)?.metadata?.save).toMatchObject({ dc });
      }
    } finally {
      await app.close();
    }
  });
});
