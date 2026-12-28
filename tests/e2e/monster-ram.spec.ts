import { expect, test } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("a Giant Goat charge requires confirmation for the selected Ram and target", async ({ page }) => {
  const name = "Hillside " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryCampaign(page, name, "dnd-5e-srd");
  const monster = async (threatId: string, name: string) => {
    const placed = await page.request.post(table.url + "/systems/dnd-5e-srd/monsters", {
      headers: { "idempotency-key": crypto.randomUUID() }, data: { threatId, name },
    });
    await expect(placed).toBeOK();
    return (await placed.json()).actor as Actor;
  };
  try {
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find(row => row.active)!;
    const goat = await monster("giant-goat", "Ramona");
    const first = await monster("brown-bear", "Oak");
    const second = await monster("ape", "Ash");
    const token = await placeSceneToken(page.request, scene.id, { name: goat.name, actorId: goat.id, x: 300, y: 250 });
    await placeSceneToken(page.request, scene.id, { name: first.name, actorId: first.id, x: 250, y: 250 });
    await placeSceneToken(page.request, scene.id, { name: second.name, actorId: second.id, x: 350, y: 250 });
    await page.goto(table.live);
    await expectCurrentCampaign(page, name);
    await selectInspectorPanel(page, "Actors");
    await page.locator(`button[data-token-id="${token.id}"]`).click();
    await page.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = page.getByRole("region", { name: "Actor action sheet" });
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    await sheet.getByLabel("Choose an action", { exact: true }).selectOption("monster-ram-damage");
    const target = preview.getByLabel("Action target actor");
    const charge = preview.getByRole("checkbox", { name: /Charge .*20 feet straight/ });
    await target.selectOption(first.id);
    await preview.getByLabel("Apply action effect").check();
    await expect(charge).not.toBeChecked();
    await charge.check();
    await target.selectOption(second.id);
    await expect(charge).not.toBeChecked();
    await target.selectOption(first.id);
    await expect(charge).not.toBeChecked();
    await charge.check();
    const prepared = page.waitForResponse(response => response.url().endsWith("/actors/" + goat.id + "/roll") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    const review = await prepared;
    expect(review.request().postDataJSON()).toMatchObject({ targetActorId: first.id, effectChoice: "charge" });
    expect((await review.json()).rolls[0].formula).toBe("1d6+3+2d4");
    const dialog = page.getByRole("dialog", { name: /^Review / });
    await expect(dialog).toContainText("Prone");
    await dialog.getByRole("button", { name: "Commit exact action" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(charge).not.toBeChecked();
    const read = async (actor: Actor) => (await (await page.request.get(tableApi + "/actors/" + actor.id)).json()).data;
    expect((await read(first)).conditions).toMatchObject([{ id: "prone" }]);
    expect((await read(second)).hp).toEqual(second.data.hp);
  } finally {
    await table.remove();
  }
});
