import { expect, test } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("a GM reviews legacy monster defenses before updating only the selected sheet", async ({ page }) => {
  const name = "Tomb " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryCampaign(page, name, "dnd-5e-srd");
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  try {
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find(row => row.active)!;
    const placed = await page.request.post(table.url + "/systems/dnd-5e-srd/monsters", {
      headers: headers(), data: { threatId: "skeleton", name: "Gate guard" },
    });
    await expect(placed).toBeOK();
    const { actor } = await placed.json();
    const path = tableApi + "/actors/" + actor.id;
    const { statBlock } = actor.data.monster;
    delete statBlock.conditionImmunities;
    delete statBlock.damageDefenses;
    statBlock.initiative = 11;
    await expect(await page.request.patch(path, {
      headers: headers(), data: { data: actor.data, expectedUpdatedAt: actor.updatedAt, manualOverrideReason: "Legacy test actor" },
    })).toBeOK();
    const token = await placeSceneToken(page.request, scene.id, { name: actor.name, actorId: actor.id });
    await page.goto(table.live);
    await expectCurrentCampaign(page, name);
    await selectInspectorPanel(page, "Actors");
    await page.locator(`button[data-token-id="${token.id}"]`).click();
    await page.getByRole("tab", { name: "Stats", exact: true }).click();
    const review = page.getByText("Review SRD defenses", { exact: true });
    await review.click();
    const panel = review.locator("..");
    await expect(panel).toContainText("poisoned");
    await expect(panel).toContainText("bludgeoning");
    expect((await (await page.request.get(path)).json()).data.monster.statBlock.conditionImmunities).toBeUndefined();
    await panel.getByRole("button", { name: "Update defenses" }).click();
    await expect(review).toHaveCount(0);
    const updated = (await (await page.request.get(path)).json()).data.monster.statBlock;
    expect(updated).toMatchObject({ initiative: 11, damageDefenses: { immunity: ["poison"] } });
    expect(updated.conditionImmunities).toContain("poisoned");
  } finally {
    await table.remove();
  }
});
