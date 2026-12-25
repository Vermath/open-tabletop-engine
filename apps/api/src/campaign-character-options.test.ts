import type { CharacterPlan, DndCustomContentKind } from "@open-tabletop/api-contracts";
import type { Item } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { dndCharacterReviewValidation } from "./dnd-character-review.js";
import { bookKindGuides } from "./book-guide.js";
import { campaignId, endpoint, fighter, gm, guidedCreator, player, scores } from "./fixtures/guided-character.js";

const base = "/api/v1/campaigns/" + campaignId;
type Origins = { campaignTemplates?: Array<{ id: string; name: string }>; species: Array<{ id: string }>; spellOptions: Array<{ id: string }>; campaignGuides?: Record<string, { from: string }> };

async function table() {
  const creator = await guidedCreator();
  const { app, store, post } = creator;
  store.state.campaigns.find((row) => row.id === campaignId)!.defaultSystemId = "dnd-5e-srd";
  const add = async (kind: DndCustomContentKind, over: object = {}, userId = gm) => {
    const { name, summary, data } = bookKindGuides[kind].example;
    return post(base + "/dnd/custom-content", {
      kind, name, summary, sourceName: "Tides of the Deep", sourceVersion: "1", contentVersion: "1", license: { usage: "private_home_game", name: "Private" },
      data: { ...data, ...over }, expectedUpdatedAt: store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt,
    }, userId);
  };
  const id = async (...args: Parameters<typeof add>) => {
    const response = await add(...args);
    expect(response.statusCode, response.body).toBe(201);
    return "campaign-item:" + response.json<{ item: Item }>().item.id;
  };
  const origins = async (userId: string) => {
    const response = await app.inject({ url: base + "/systems/dnd-5e-srd/character-origins", headers: { "x-user-id": userId } });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    return response.json<Origins>();
  };
  return { ...creator, add, id, origins };
}

it("lets a player plan a character from the GM's book, but only the GM adds or creates", async () => {
  const { app, store, post, add, id, origins } = await table();
  try {
    expect((await origins(player)).campaignTemplates).toBeUndefined();
    for (const kind of ["class", "species", "background", "spell"] as const) expect((await add(kind, {}, player)).statusCode).toBe(403);
    const templateId = await id("class"), speciesId = await id("species"), backgroundId = await id("background"), spellId = await id("spell", { level: 1 });

    const offered = await origins(player);
    expect(offered.campaignTemplates).toMatchObject([{ id: templateId, name: "Tidewarden" }]);
    expect(offered.species.map((row) => row.id)).toContain(speciesId);
    expect(offered.spellOptions.map((row) => row.id)).toContain(spellId);
    expect(offered.campaignGuides?.[templateId]?.from).toBe("Tides of the Deep");

    const background = bookKindGuides.background.example.data as { abilityScoreOptions: string[] };
    const choices = {
      templateId, speciesId, backgroundId, name: "Una", abilityScoreMethod: "point-buy", abilityScores: scores,
      abilityScoreIncreases: { [background.abilityScoreOptions[0]!]: 2, [background.abilityScoreOptions[1]!]: 1 },
      classSkillProficiencies: ["athletics", "medicine"], originLanguageChoices: ["elvish", "dwarvish"], classLanguageChoices: [],
      classEquipmentPackageId: "book", backgroundEquipmentPackageId: "coins", weaponMasteryChoices: [], classCantripChoices: [], classPreparedSpellChoices: [spellId],
    };
    const preview = await post(endpoint + "/preview", choices, player);
    expect(preview.json().preview.issues).toEqual([]);
    const member = store.state.members.find((row) => row.userId === player && row.campaignId === campaignId)!;
    const sent = await post(base + "/character-plans", { action: "send", memberId: member.id, memberUpdatedAt: member.updatedAt, expectedUpdatedAt: null, choices }, player);
    expect(sent.statusCode, sent.body).toBe(200);
    const plan = store.state.characterPlans[0] as CharacterPlan;
    const create = { ...choices, creationMode: "level-one-srd", ownerUserId: player, sourcePlanId: plan.id };
    expect((await post(endpoint, create, player)).statusCode).toBe(403);
    const made = await post(endpoint, create);
    expect(made.statusCode, made.body.slice(0, 400)).toBe(200);
    const { actor, items } = made.json<{ actor: { id: string; data: Record<string, unknown> }; items: Item[] }>();
    expect(actor.data).toMatchObject({ class: "Tidewarden", resources: { tide: { current: 0, max: 3 } }, currency: { gp: 59 } });
    expect(items.map((item) => item.name)).toEqual(expect.arrayContaining(["Chain Mail", "Shield", "Breaker", bookKindGuides.spell.example.name]));

    // The sheet keeps working after the GM edits or removes the book, and isn't held to the bundled rules.
    const live = store.state.actors.find((row) => row.id === actor.id)!;
    expect(actor.data.dnd5eCharacterCreation).toBeUndefined();
    expect(dndCharacterReviewValidation(live, store.state.items.filter((item) => item.actorId === live.id)).issues.filter((issue) => issue.severity === "error")).toEqual([]);
  } finally { await app.close(); }
});

it("keeps campaign options inside their campaign and away from watchers", async () => {
  const { app, store, post, id, origins } = await table();
  try {
    const templateId = await id("class");
    // A quick create would skip every choice the class needs.
    expect((await post(endpoint, { templateId, name: "Una" })).statusCode).toBe(400);
    store.state.members.find((row) => row.userId === player && row.campaignId === campaignId)!.role = "observer";
    expect(await origins(player)).not.toHaveProperty("campaignTemplates");
    for (const item of store.state.items) if (!item.actorId && item.data.customContentKind) item.campaignId = "camp_other";
    expect(await origins(gm)).not.toHaveProperty("campaignTemplates");
    expect((await post(endpoint + "/preview", { templateId })).statusCode).toBe(404);
  } finally { await app.close(); }
});

it("keeps a bundled class under the bundled rules when a book only adds a subclass for it", async () => {
  const { app, store, post, id } = await table();
  try {
    await id("subclass", { parentClass: "Fighter", selectionLevel: 3 });
    const made = await post(endpoint, fighter);
    expect(made.statusCode, made.body.slice(0, 400)).toBe(200);
    const actor = store.state.actors.find((row) => row.id === made.json<{ actor: { id: string } }>().actor.id)!;
    expect(actor.data).toMatchObject({ dnd5eCharacterCreation: { templateId: "fighter" }, dnd5eCustomSubclasses: [{ name: bookKindGuides.subclass.example.name }] });
    expect(dndCharacterReviewValidation(actor, store.state.items.filter((item) => item.actorId === actor.id)).issues).toEqual([]);
  } finally { await app.close(); }
});
