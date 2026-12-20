import { expect, test } from "@playwright/test";
import type { Actor, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("a level five fighter can resume an Attack against another target and use Action Surge", async ({ page }, info) => {
  test.slow();
  const name = "Skirmish " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryCampaign(page, name, "dnd-5e-srd");
  const create = async <T>(path: string, data: object) => {
    const campaign = await page.request.get(table.url);
    await expect(campaign).toBeOK();
    const response = await page.request.post(table.url + path, {
      data: { ...data, expectedUpdatedAt: (await campaign.json()).updatedAt },
      headers: { "idempotency-key": crypto.randomUUID() },
    });
    await expect(response).toBeOK();
    return response.json() as Promise<T>;
  };
  try {
    const map = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((row) => row.active)!;
    const combatants: Combat["combatants"] = [];
    for (const [index, name] of ["Juniper", "Oak", "Elm"].entries()) {
      const actor = await create<Actor>("/actors", {
        name, type: index ? "monster" : "character", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_gm",
        data: {
          hp: { current: 34, max: 40 },
          ...(!index ? { class: "Fighter", level: 5, attributes: { strength: 16, dexterity: 12 },
            resources: { actionSurge: { current: 1, max: 1, recovery: "short" } } } : {}),
        },
      });
      const token = await placeSceneToken(page.request, map.id, { name, actorId: actor.id,
        disposition: index ? "hostile" : "friendly", x: 250 + index * 50, y: 250 });
      combatants.push({ id: "seat-" + index, tokenId: token.id, actorId: actor.id, name, initiative: 18 - index, defeated: false });
    }
    const hero = combatants[0]!.actorId!;
    const sword = await create<Item>("/items", {
      name: "Longsword", type: "item", systemId: "dnd-5e-srd", actorId: hero,
      data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true },
    });
    await create<Combat>("/combats", { combatants });
    const sheet = page.getByRole("region", { name: "Actor action sheet" });
    const turn = sheet.getByRole("group", { name: "Turn resources" });
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    const action = sheet.getByLabel("Choose an action", { exact: true });
    const open = async () => {
      await expectCurrentCampaign(page, name);
      await selectInspectorPanel(page, "Actors");
      await page.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: "Juniper" }).click();
      await page.getByRole("tab", { name: "Actions", exact: true }).click();
      await expect(turn).toContainText("Acting now");
      await preview.getByLabel("Apply action effect").uncheck();
      await preview.getByLabel("Consume action resources").check();
    };
    async function review(rollId: string, effect: string) {
      await action.selectOption(rollId);
      await expect(preview).toContainText(effect);
      await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
      const review = page.getByRole("dialog", { name: /^Review / });
      await expect(review).toContainText(effect);
      await review.getByRole("button", { name: "Commit exact action" }).click();
      await expect(review).toHaveCount(0);
    }
    const rollId = "item-" + sword.id + "-attack";
    await page.goto(table.live);
    await open();
    await preview.getByLabel("Action target actor").selectOption(combatants[1]!.actorId!);
    await review(rollId, "0 Actions left · 1 attack left");
    await expect(turn).toContainText("1 attack left");

    await page.reload();
    await open();
    await expect(turn).toContainText("1 attack left");
    await preview.getByLabel("Action target actor").selectOption(combatants[2]!.actorId!);
    await review(rollId, "0 Actions left");
    await expect(turn).not.toContainText("1 attack left");
    await expect(preview).toContainText("Standard Action already used");
    await review("feature-action-surge", "1 Action left");
    await expect(turn).toContainText("1/2");
    await review(rollId, "0 Actions left · 1 attack left");
    await expect(turn).toContainText("1 attack left");
    const saved = await page.request.get(tableApi + "/actors/" + hero);
    await expect(saved).toBeOK();
    const [ledger] = Object.values((await saved.json()).data.rulesEngine.actionEconomy.standardActions);
    expect(ledger).toMatchObject({ actionsUsed: 2, uses: [{ attack: { used: 2 } }, { attack: { used: 1 } }] });
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await turn.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("extra-attack.png") });
    }
  } finally {
    await table.remove();
  }
});
