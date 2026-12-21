import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";
import type { Actor, Campaign, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { button, capture } from "./map-drawing.js";
import { expectCurrentCampaign, tableApi, tableRoute, temporaryCampaign } from "./table-seats.js";

async function read<T>(result: Promise<APIResponse>): Promise<T> {
  const response = await result;
  await expect(response).toBeOK();
  return response.json();
}

test("a Soldier keeps the higher Savage Attacker roll and spends the feat on one reviewed hit", async ({ page }, info) => {
  test.slow();
  const title = "Rook Pass";
  const table = await temporaryCampaign(page, title, "dnd-5e-srd");
  try {
    const create = async <T>(path: string, data: object) => read<T>(page.request.post(table.url + path, {
      headers: { "idempotency-key": randomUUID() },
      data: { ...data, expectedUpdatedAt: (await read<Campaign>(page.request.get(table.url))).updatedAt },
    }));
    const { actor, items } = await create<{ actor: Actor; items: Item[] }>("/systems/dnd-5e-srd/characters", {
      templateId: "fighter", creationMode: "level-one-srd", name: "Garrick Fell", ownerUserId: "usr_demo_gm",
      backgroundId: "soldier", speciesId: "orc", abilityScoreMethod: "standard-array",
      abilityScoreIncreases: { strength: 2, constitution: 1 },
      standardArrayAssignment: { strength: 15, constitution: 14, dexterity: 13, wisdom: 12, intelligence: 10, charisma: 8 },
      originLanguageChoices: ["orc", "elvish"], classSkillProficiencies: ["perception", "survival"],
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a",
      backgroundToolProficiencyChoice: "dice-set", weaponMasteryChoices: ["greatsword", "flail", "javelin"],
      fightingStyle: "defense",
    });
    expect(actor.data.feats).toContain("Savage Attacker");
    const sword = items.find(item => item.data.compendiumId === "greatsword")!;
    expect(sword).toMatchObject({ actorId: actor.id, name: "Greatsword", data: { equipped: true, damage: "2d6" } });

    const foe = await create<Actor>("/actors", {
      name: "Mire Hulk", type: "monster", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_gm",
      data: { hp: { current: 50, max: 50 }, attributes: { dexterity: 1 }, conditions: ["prone"] },
    });
    const scene = (await read<Scene[]>(page.request.get(table.url + "/scenes"))).find(row => row.active)!;
    const combatants: Combat["combatants"] = [];
    for (const [index, { id, name }] of [actor, foe].entries()) {
      const token = await placeSceneToken(page.request, scene.id, {
        name, actorId: id, disposition: index ? "hostile" : "friendly", x: 250 + index * 50, y: 250,
      });
      combatants.push({ id: "seat-" + index, actorId: id, tokenId: token.id, name, initiative: 18 - index, defeated: false });
    }
    const combat = await create<Combat>("/combats", { combatants });
    const saved = (id: string) => read<Actor>(page.request.get(tableApi + "/actors/" + id));
    await page.setViewportSize({ width: 1440, height: 940 });
    await page.goto(table.live);
    await expectCurrentCampaign(page, title);
    await selectInspectorPanel(page, "Actors");
    await page.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: actor.name }).click();
    await page.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = page.getByRole("region", { name: "Actor action sheet" });
    await expect(sheet.getByRole("group", { name: "Turn resources" })).toContainText("Acting now");
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    const rollId = "item-" + sword.id + "-attack";
    await sheet.getByLabel("Choose an action", { exact: true }).selectOption(rollId);
    await preview.getByLabel("Action target actor").selectOption(foe.id);
    await preview.getByLabel("Check range and cover").check();
    const savage = preview.getByLabel("Use Savage Attacker", { exact: true });
    const review = page.getByRole("dialog", { name: /^Review / });
    const route = tableRoute(table.url + "/systems/dnd-5e-srd/actors/" + actor.id + "/roll");

    // A prone adjacent target grants Advantage. Two natural ones still miss.
    for (let attempt = 0; attempt < 4; attempt++) {
      await preview.getByLabel("Roll damage on a hit").check();
      await expect(savage).not.toBeChecked();
      await savage.check();
      const [response] = await Promise.all([
        page.waitForResponse(r => route(r.url()) && r.request().method() === "POST" && r.request().postDataJSON().prepare === true),
        button(preview, "Continue to final review for previewed action").click(),
      ]);
      expect(response.request().postDataJSON()).toMatchObject({ rollId, targetActorId: foe.id, strike: true, savageAttacker: true });
      expect(response.ok(), (await response.text()).slice(0, 200)).toBe(true);
      const { preparation, resolution, rolls } = await response.json();
      const { metadata } = resolution.action;
      if (metadata.criticalOutcomes[0].outcome === "miss") {
        expect(metadata.savageAttacker).toBeUndefined();
        await button(review, "Cancel").click();
        await expect(review).toBeHidden();
        continue;
      }

      const { totals, kept } = metadata.savageAttacker;
      expect(totals).toHaveLength(2);
      expect([0, 1]).toContain(kept);
      const damage = Math.max(...totals);
      expect(totals[kept]).toBe(damage);
      expect(rolls).toHaveLength(2);
      expect(rolls[1].total).toBe(damage);
      const receipt = review.locator('dt:text-is("Savage Attacker") + dd');
      await expect(receipt).toContainText(totals.join(" or ") + " · kept " + damage);
      await expect(review).toContainText("Use Savage Attacker for this turn");
      await expect(review).not.toContainText("action-resolution");
      await receipt.scrollIntoViewIfNeeded();
      await capture(page, info, "savage-attacker");
      expect((await saved(foe.id)).data.hp).toMatchObject({ current: 50 });

      const [commit] = await Promise.all([
        page.waitForResponse(r => route(r.url()) && r.request().method() === "POST" &&
          r.request().postDataJSON().preparedPreviewKey === preparation.preparedPreviewKey),
        button(review, "Commit exact action").click(),
      ]);
      expect(commit.ok(), (await commit.text()).slice(0, 200)).toBe(true);
      const result = await commit.json();
      expect(result.resolution.action.metadata.savageAttacker).toEqual(metadata.savageAttacker);
      expect(result.rolls).toHaveLength(2);
      expect(result.rolls[1]).toMatchObject({ total: damage, terms: rolls[1].terms });
      expect(result.resolution.effects).toMatchObject([{ type: "damage", damageType: "slashing", targetActorId: foe.id, amount: damage }]);
      await expect(review).toBeHidden();
      expect((await saved(foe.id)).data.hp).toMatchObject({ current: 50 - damage });
      expect((await saved(actor.id)).data.rulesEngine).toMatchObject({
        actionEconomy: { standardActions: { [combat.id]: { actionsUsed: 1, savageAttacker: true } } },
      });
      return;
    }
    throw new Error("All four reviewed strikes missed");
  } finally {
    await table.remove();
  }
});
