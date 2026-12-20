import { type Actor, type DndControlledCreatureActionHandoff, type DndControlledCreatureCreateRequest, type Item } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const api = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
const creatures = api + "/controlled-creatures";

it("prepares a spellbook ritual, lets a GM place one familiar for its caster, and lets that seat dismiss it", async () => {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  try {
    const create = await app.inject({ method: "POST", url: api + "/characters", headers: gm, payload: {
      creationMode: "level-one-srd", templateId: "wizard", name: "The bookkeeper", ownerUserId: player["x-user-id"],
      backgroundId: "criminal", speciesId: "orc", abilityScoreIncreases: { intelligence: 2, dexterity: 1 },
      classSkillProficiencies: ["arcana", "history"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", weaponMasteryChoices: [],
      classCantripChoices: ["acid-splash", "message", "poison-spray"],
      wizardSpellbookChoices: ["alarm", "charm-person", "comprehend-languages", "detect-magic", "disguise-self", "find-familiar"],
      classPreparedSpellChoices: ["alarm", "charm-person", "detect-magic", "disguise-self"],
    } });
    expect(create.statusCode, create.body).toBe(200);
    const wizard = create.json().actor as Actor;
    const spell = (create.json().items as Item[]).find((row) => row.name === "Find Familiar")!;
    expect(spell.data.prepared).toBe(false);
    const spellOnly = await app.inject({
      method: "POST", url: api + "/actors/" + wizard.id + "/roll", headers: { ...player, "idempotency-key": "spell-only" },
      payload: { rollId: "spell-" + spell.id + "-effect", prepare: true, consumeResources: true, ritualCast: true },
    });
    expect(spellOnly.statusCode, spellOnly.body).toBe(200);
    expect(spellOnly.json()).not.toHaveProperty("controlledCreatureHandoff");
    const prepare = async (headers: typeof player, key: string) => {
      const response = await app.inject({
        method: "POST", url: api + "/actors/" + wizard.id + "/roll", headers: { ...headers, "idempotency-key": key },
        payload: { rollId: "spell-" + spell.id + "-effect", prepare: true, consumeResources: true, ritualCast: true,
          controlledCreature: { sceneId: "scn_vault_entry", token: { x: 100, y: 50, width: 50, height: 50, disposition: "friendly" } } },
      });
      expect(response.statusCode, response.body).toBe(200);
      const handoff = response.json().controlledCreatureHandoff as DndControlledCreatureActionHandoff;
      expect(handoff.action.payment).toBe("Ritual without a spell slot");
      expect(handoff.prefill).toMatchObject({ ownerUserId: wizard.ownerUserId, controllerUserId: wizard.ownerUserId });
      const request = handoff.prefill as DndControlledCreatureCreateRequest;
      request.actor.name = "Clover";
      request.actor.data = handoff.forms!.find((row) => row.id === "owl")!.data;
      (request.actor.data.monster as { statBlock: { creatureType: string } }).statBlock.creatureType = "Celestial";
      return request;
    };
    const review = async (headers: typeof gm, payload: DndControlledCreatureCreateRequest) =>
      app.inject({ method: "POST", url: creatures + "/preview", headers, payload });
    const before = store.state.rolls.length;
    const playerRequest = await prepare(player, "ask-for-owl");
    expect((await review(player, playerRequest)).statusCode).toBe(403);
    expect((await review(gm, playerRequest)).statusCode).toBe(409);
    const request = await prepare(gm, "place-owl");
    const forged = structuredClone(request);
    forged.actor.data.armorClass = 35;
    expect((await review(gm, forged)).statusCode).toBe(409);
    const preview = await review(gm, request);
    expect(preview.json().ready, preview.body).toBe(true);
    expect(store.state.rolls).toHaveLength(before);
    const confirm = () => app.inject({ method: "POST", url: creatures, headers: { ...gm, "idempotency-key": "place-owl-confirm" },
      payload: { request, previewToken: preview.json().previewToken, expectedUpdatedAt: preview.json().requiredRevisions } });
    const placed = await confirm();
    expect(placed.statusCode, placed.body).toBe(200);
    expect((await confirm()).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.rolls).toHaveLength(before + 1);
    expect(store.state.actors.find((actor) => actor.id === wizard.id)?.data.spellSlots).toEqual(wizard.data.spellSlots);
    const owlId = placed.json().records[0].linkedActorId;
    expect(store.state.tokens.filter((token) => token.actorId === owlId)).toEqual([expect.objectContaining({ ownerUserIds: [wizard.ownerUserId] })]);
    const list = await app.inject({ method: "GET", url: creatures, headers: player });
    const owl = list.json().records.find((entry: { actor: Actor }) => entry.actor.id === owlId);
    expect(owl.actor).toMatchObject({ ownerUserId: wizard.ownerUserId, type: "monster", data: {
      monster: { statBlock: { creatureType: "Celestial", actions: [] } }, dnd5eCompanion: { formId: "owl" },
    } });
    const another = await prepare(gm, "place-again");
    const blocked = await review(gm, another);
    expect(blocked.json()).toMatchObject({ ready: false, errors: [expect.stringContaining("existing familiar")] });
    const dismiss = await app.inject({
      method: "POST", url: creatures + "/" + owlId + "/end", headers: { ...player, "idempotency-key": "owl-dismiss" },
      payload: { reason: "dismissed", expectedUpdatedAt: owl.requiredRevisions },
    });
    expect(dismiss.statusCode, dismiss.body).toBe(200);
    expect(store.state.tokens.some((token) => token.actorId === owlId)).toBe(false);
    expect((await review(gm, another)).json().ready).toBe(true);
  } finally {
    await app.close();
  }
});
