import { randomUUID } from "node:crypto";
import { abilityRollFormula, rolledScore, type CharacterScores } from "@open-tabletop/api-contracts/character-scores";
import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { Actor, DiceRoll, Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { dndCharacterReviewValidation } from "./dnd-character-review.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const endpoint = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/characters";
const fighter = {
  creationMode: "level-one-srd", templateId: "fighter", name: "Moss Glade", ownerUserId: player,
  backgroundId: "soldier", speciesId: "orc", classEquipmentPackageId: "equipment-a",
  backgroundEquipmentPackageId: "equipment-a", backgroundToolProficiencyChoice: "dice-set",
  classSkillProficiencies: ["acrobatics", "perception"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
  weaponMasteryChoices: ["greatsword", "flail", "handaxe"], fightingStyle: "defense",
  abilityScoreIncreases: { strength: 2, constitution: 1 }
};
const scores = { strength: 15, dexterity: 15, constitution: 15, intelligence: 8, wisdom: 8, charisma: 8 };

async function harness() {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const post = (route: string, payload: object, userId = gm, key: string = randomUUID()) =>
    app.inject({ method: "POST", url: route, headers: { "x-user-id": userId, "idempotency-key": key }, payload });
  const draw = async (userId: string) => {
    const response = await post("/api/v1/dice/roll", { campaignId, expectedUserId: userId, formula: abilityRollFormula, visibility: "whisper", label: "Ability scores" }, userId);
    expect(response.statusCode, response.body).toBe(200);
    const roll = response.json<DiceRoll>();
    const dice = roll.terms.map((group) => group.results!);
    const sorted = dice.map(rolledScore).sort((a, b) => b - a);
    return {
      abilityScoreMethod: "rolled",
      abilityScores: Object.fromEntries(dnd5eAbilities.map((ability, i) => [ability, sorted[i]!])) as typeof scores,
      scoreRoll: { rollId: roll.id, dice }
    } satisfies CharacterScores;
  };
  return { store, app, post, draw };
}

describe("guided creation score authority", () => {
  it("matches preview, actual sheet, owner and review across all three new methods without rolling at commit", async () => {
    const { app, store, post, draw } = await harness();
    try {
      const chatBefore = store.state.chat.length;
      const rollBefore = store.state.rolls.length;
      const rolled = await draw(gm);
      const hidden = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/rolls", headers: { "x-user-id": player } });
      expect(hidden.statusCode).toBe(200);
      expect(hidden.body).not.toContain(rolled.scoreRoll.rollId);
      for (const input of [
        { abilityScoreMethod: "manual", abilityScores: { ...scores, constitution: 18 } },
        { abilityScoreMethod: "point-buy", abilityScores: scores }, rolled
      ]) {
        const before = store.state.actors.length;
        const payload = { ...fighter, ...input };
        const preview = await post(endpoint + "/preview", payload);
        expect(preview.statusCode, preview.body).toBe(200);
        const { derived, issues } = preview.json().preview;
        expect(issues).toEqual([]);
        expect(store.state.actors).toHaveLength(before);
        const key = randomUUID();
        const result = await post(endpoint, payload, gm, key);
        expect(result.statusCode, result.body).toBe(200);
        const { actor, items, sheet } = result.json<{ actor: Actor; items: Item[]; sheet: { data: object; quickRolls: object[] } }>();
        expect(actor.ownerUserId).toBe(player);
        expect(actor.data.origin).toMatchObject(input);
        expect(actor.data.dnd5eCharacterCreation).toMatchObject({ options: input });
        expect(sheet.data).toMatchObject({ attributes: derived.abilityScores, hp: derived.hitPoints, effectiveSpeed: derived.speed, armorClass: derived.armorClass });
        expect(derived.details.actions.length).toBeGreaterThan(0);
        for (const action of derived.details.actions) {
          expect(sheet.quickRolls).toContainEqual(expect.objectContaining({ label: action.label, formula: action.formula }));
        }
        expect(dndCharacterReviewValidation(actor, items).errors).toBe(0);
        const replay = await post(endpoint, payload, gm, key);
        expect(replay.json().actor.id).toBe(actor.id);
        expect(store.state.actors).toHaveLength(before + 1);
      }
      expect(store.state.rolls).toHaveLength(rollBefore + 1);
      expect(store.state.chat).toHaveLength(chatBefore + 1);
    } finally {
      await app.close();
    }
  });

  it("rechecks the chosen owner's access at commit without invalidating an earlier receipt", async () => {
    const { app, store, post } = await harness();
    try {
      const payload = { ...fighter, abilityScoreMethod: "point-buy", abilityScores: scores };
      const key = randomUUID();
      const first = await post(endpoint, payload, gm, key);
      expect(first.statusCode, first.body).toBe(200);
      const before = store.state.actors.length;
      const inventory = store.state.items.length;
      store.state.users.find((item) => item.id === player)!.disabledAt = new Date().toISOString();
      const fresh = await post(endpoint, payload);
      expect(fresh.statusCode).toBe(400);
      expect(fresh.json().message).toContain("active campaign member");
      const existing = await post(endpoint, payload, gm, key);
      expect(existing.statusCode, existing.body).toBe(200);
      expect(existing.json().actor.id).toBe(first.json().actor.id);
      expect(store.state.actors).toHaveLength(before);
      expect(store.state.items).toHaveLength(inventory);
    } finally {
      await app.close();
    }
  });

  it("rejects substituted faces, foreign or absent rolls, overspending, hidden alternate inputs and permission changes", async () => {
    const { app, store, post, draw } = await harness();
    try {
      const rolled = await draw(gm);
      const foreign = await draw(player);
      const before = store.state.actors.length;
      const inventory = store.state.items.length;
      const fake = structuredClone(rolled);
      fake.scoreRoll.dice[0]![0] = fake.scoreRoll.dice[0]![0]! % 6 + 1;
      // Keep the new totals internally consistent to exercise the stored receipt check.
      fake.abilityScores = Object.fromEntries(dnd5eAbilities.map((ability, i) => [ability, rolledScore(fake.scoreRoll.dice[i]!) ])) as typeof scores;
      for (const invalid of [
        fake, foreign,
        { ...rolled, scoreRoll: { ...rolled.scoreRoll, rollId: "missing" } },
        { ...rolled, abilityScoreMethod: "manual" },
        { ...rolled, abilityScores: { ...rolled.abilityScores, constitution: 2 } },
        { abilityScoreMethod: "manual", abilityScores: { ...scores, charisma: 19 } },
        { abilityScoreMethod: "point-buy", abilityScores: { ...scores, charisma: 9 } },
        { abilityScoreMethod: "point-buy", abilityScores: scores, standardArrayAssignment: { ...scores, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10 } },
      ]) {
        const payload = { ...fighter, ...invalid };
        const preview = await post(endpoint + "/preview", payload);
        if (preview.statusCode === 200) {
          expect(preview.json().preview.ok).toBe(false);
          expect(preview.json().preview.derived).toBeUndefined();
        } else expect(preview.statusCode).toBe(400);
        const result = await post(endpoint, payload);
        expect(result.statusCode, result.body).toBe(400);
      }
      expect((await post(endpoint, { ...fighter, ...foreign }, player)).statusCode).toBe(403);
      expect((await post(endpoint, { ...fighter, ...rolled, creationMode: undefined })).statusCode).toBe(400);
      expect((await post(endpoint, { ...fighter, ...rolled, ownerUserId: "not-a-member" })).statusCode).toBe(400);
      store.state.rolls.find((item) => item.id === rolled.scoreRoll.rollId)!.campaignId = "different-campaign";
      expect((await post(endpoint, { ...fighter, ...rolled })).statusCode).toBe(400);
      expect(store.state.actors).toHaveLength(before);
      expect(store.state.items).toHaveLength(inventory);
    } finally {
      await app.close();
    }
  });
});
