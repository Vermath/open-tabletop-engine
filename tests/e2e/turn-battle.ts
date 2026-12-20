import { expect, type Page } from "@playwright/test";
import type { Actor, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, temporaryCampaign } from "./table-seats.js";

export async function battle(page: Page, data: Actor["data"], weapon: Pick<Item, "name" | "data">, ally = false, secondWeapon?: Pick<Item, "name" | "data">) {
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
          ...(!index ? data : {}),
        },
      });
      const token = await placeSceneToken(page.request, map.id, { name, actorId: actor.id,
        disposition: index === 0 || (ally && index === 2) ? "friendly" : "hostile", x: 250 + index * 50, y: 250 });
      combatants.push({ id: "seat-" + index, tokenId: token.id, actorId: actor.id, name, initiative: 18 - index, defeated: false });
    }
    const hero = combatants[0]!.actorId!;
    const item = await create<Item>("/items", { type: "item", systemId: "dnd-5e-srd", actorId: hero, ...weapon });
    const second = secondWeapon && await create<Item>("/items", { type: "item", systemId: "dnd-5e-srd", actorId: hero, ...secondWeapon });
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
    await page.goto(table.live);
    await open();
    return { table, hero, turn, preview, action, combatants, open, review, sceneId: map.id, second, rollId: "item-" + item.id + "-attack" };
  } catch (error) {
    await table.remove();
    throw error;
  }
}
