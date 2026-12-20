import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { abilityRollFormula, rolledScore, type CharacterScores } from "@open-tabletop/api-contracts/character-scores";
import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { DiceRoll } from "@open-tabletop/core";
import { expect } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStateStore } from "../store.js";

export const campaignId = "camp_demo";
export const gm = "usr_demo_gm";
export const player = "usr_demo_player";
export const endpoint = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/characters";
export const fighter = {
  creationMode: "level-one-srd", templateId: "fighter", name: "Moss Glade", ownerUserId: player,
  backgroundId: "soldier", speciesId: "orc", classEquipmentPackageId: "equipment-a",
  backgroundEquipmentPackageId: "equipment-a", backgroundToolProficiencyChoice: "dice-set",
  classSkillProficiencies: ["acrobatics", "perception"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
  weaponMasteryChoices: ["greatsword", "flail", "handaxe"], fightingStyle: "defense",
  abilityScoreIncreases: { strength: 2, constitution: 1 }
};
export const scores = { strength: 15, dexterity: 15, constitution: 15, intelligence: 8, wisdom: 8, charisma: 8 };

export async function guidedCreator() {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const post = (route: string, payload: object, userId = gm, key: string = randomUUID()): Promise<LightMyRequestResponse> =>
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
