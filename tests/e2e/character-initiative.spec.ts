import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { button, capture } from "./map-drawing.js";
import { expectCurrentCampaign, tableRoute, temporaryCampaign } from "./table-seats.js";

test("the GM rolls surprised initiative for an Alert Rogue and preserves another character's manual zero", async ({ page }, info) => {
  test.slow();
  const title = "The Night Watch";
  const table = await temporaryCampaign(page, title, "dnd-5e-srd");
  try {
    const scenes = await page.request.get(table.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    async function character(templateId: string, name: string, x: number, choices = {}) {
      const created = await page.request.post(table.url + "/systems/dnd-5e-srd/characters", {
        headers: { "idempotency-key": randomUUID() },
        data: { templateId, name, ownerUserId: "usr_demo_gm", ...choices },
      });
      await expect(created).toBeOK();
      const { actor, sheet } = await created.json();
      const token = await placeSceneToken(page.request, scene.id, { actorId: actor.id, name, x, y: 350 });
      return { token, sheet };
    }

    const { token: rogue, sheet } = await character("rogue", "Tess Rook", 450, {
      creationMode: "level-one-srd", speciesId: "halfling", backgroundId: "criminal",
      abilityScoreMethod: "standard-array", abilityScoreIncreases: { dexterity: 2, constitution: 1 },
      standardArrayAssignment: { dexterity: 15, constitution: 14, wisdom: 13, intelligence: 12, charisma: 10, strength: 8 },
      originLanguageChoices: ["halfling", "elvish"], classLanguageChoices: ["common-sign-language"],
      classSkillProficiencies: ["perception", "investigation", "acrobatics", "deception"],
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a",
      weaponMasteryChoices: ["dagger", "shortsword"], rogueExpertiseChoices: ["stealth", "perception"],
    });
    const { token: fighter } = await character("fighter", "Garrick Fell", 550);
    // Dexterity +3 plus Alert's proficiency bonus +2 also applies with Disadvantage.
    expect(sheet.data).toMatchObject({ attributes: { dexterity: 17 }, proficiencyBonus: 2, feats: expect.arrayContaining(["Alert"]) });
    expect(sheet.quickRolls).toContainEqual(expect.objectContaining({ id: "initiative", formula: "1d20+5" }));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(table.live);
    await expectCurrentCampaign(page, title);
    await selectInspectorPanel(page, "Combat");
    await button(page, "Review combatants").click();
    const review = page.getByRole("dialog", { name: "Review " + scene.name, exact: true });
    await expect(button(review, "Select all")).toBeDisabled();
    const roll = review.getByRole("checkbox", { name: "Roll for characters without totals", exact: true });
    const total = review.getByRole("spinbutton", { name: rogue.name + " initiative" });
    const manual = review.getByRole("spinbutton", { name: fighter.name + " initiative" });
    const start = button(review, "Start combat (2)");
    await expect(roll).not.toBeChecked();
    await manual.fill("0");
    await expect(start).toBeDisabled();
    await review.getByRole("checkbox", { name: /Server-roll initiative/ }).uncheck();
    await roll.check();
    await expect(total).toHaveValue("");
    await expect(total).toHaveAttribute("placeholder", "Roll");
    await expect(manual).toHaveValue("0");
    await review.getByRole("listitem").filter({ hasText: rogue.name }).getByRole("checkbox", { name: "Surprised" }).check();
    await expect(start).toBeEnabled();
    await capture(page, info, "character-initiative");

    const startRoute = tableRoute(table.url + "/combats/start");
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && startRoute(r.url())),
      start.click(),
    ]);
    expect(response.request().postDataJSON()).toMatchObject({
      sceneId: scene.id, manualTurnOrder: false,
      participants: expect.arrayContaining([
        { tokenId: rogue.id, initiativeMode: "character", expectedTokenUpdatedAt: rogue.updatedAt, surprised: true },
        { tokenId: fighter.id, initiativeMode: "manual", initiative: 0, surprised: false },
      ]),
    });
    expect(response.ok(), "Start combat HTTP " + response.status()).toBe(true);
    const { combat, rolls, chatMessages } = await response.json();
    expect(rolls).toHaveLength(1);
    const [initiative] = rolls;
    expect(initiative).toMatchObject({ actorId: rogue.actorId, formula: "2d20kl1+5", visibility: "public" });
    const dice = initiative.terms[0];
    expect(dice).toMatchObject({ type: "die", sides: 20, count: 2, keep: "lowest", keepCount: 1 });
    expect(dice.results).toHaveLength(2);
    expect(initiative.total).toBe(Math.min(...dice.results) + 5);
    expect(chatMessages).toMatchObject([{ rollId: initiative.id, visibility: "public" }]);
    expect(combat.combatants).toMatchObject([
      { tokenId: rogue.id, initiative: initiative.total, surprised: true },
      { tokenId: fighter.id, initiative: 0 },
    ]);
    await expect(review).toBeHidden();
    const order = page.getByRole("region", { name: "Turn order on the map" });
    await expect(order.getByRole("button", { name: rogue.name + ", initiative " + initiative.total })).toHaveAttribute("aria-current", "step");
    await expect(order.getByRole("button", { name: fighter.name + ", initiative 0" })).toBeVisible();
  } finally {
    await table.remove();
  }
});
