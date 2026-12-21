import { expect, test } from "@playwright/test";
import { tableApi } from "./table-seats.js";
import { battle } from "./turn-battle.js";

test("a GM checks reach, changes a ruling, then throws past a guard at a target in cover", async ({ page }, info) => {
  test.slow();
  const { table, sceneId, hero, turn, preview, action, combatants, rollId } = await battle(page, {
    class: "Fighter", level: 1, attributes: { strength: 14, dexterity: 12 },
  }, {
    name: "Javelin",
    data: { category: "weapon", weaponKind: "melee", weaponCategory: "simple", damage: "1d6",
      damageType: "piercing", ability: "strength", equipped: true, properties: ["thrown"], range: "30/120" },
  });
  try {
    const pair = { sourceTokenId: combatants[0]!.tokenId, targetTokenId: combatants[2]!.tokenId };
    const url = tableApi + "/scenes/" + sceneId;
    const scene = await page.request.get(url);
    await expect(scene).toBeOK();
    const ruling = await page.request.post(url + "/cover-overrides", {
      headers: { "idempotency-key": crypto.randomUUID() },
      data: { ...pair, level: "half", expectedUpdatedAt: (await scene.json()).updatedAt },
    });
    await expect(ruling).toBeOK();
    await action.selectOption(rollId);
    await preview.getByLabel("Action target actor").selectOption(combatants[2]!.actorId!);
    const map = preview.getByRole("checkbox", { name: "Check range and cover" });
    const next = preview.getByRole("button", { name: "Continue to final review for previewed action" });
    await expect(map).not.toBeChecked();
    await map.focus();
    await map.press("Space");
    await expect(preview).toContainText("10 ft · 5 ft reach · GM ruling · half cover (+2 AC)");
    await expect(preview.getByRole("status", { name: "Action review progress" })).toContainText("5 ft reach");
    await expect(next).toBeDisabled();
    const override = preview.getByLabel("GM ruling for this attack");
    await override.selectOption("advantage");
    await expect(preview).toContainText("GM override · advantage roll. Ignore range and cover.");
    await expect(next).toBeEnabled();

    // Oak is within five feet. Throwing at Elm loses the GM's melee
    // exception, picks up the adjacent enemy, and still honors Elm's cover.
    await preview.getByLabel("Weapon attack type").selectOption("thrown");
    await expect(override).toHaveValue("");
    const summary = "10 ft · Thrown 30/120 ft · GM ruling · half cover (+2 AC) · close combat";
    await expect(preview).toContainText(summary);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await override.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("weapon-map.png") });
    }
    const prepared = page.waitForResponse(response => response.url().endsWith("/actors/" + hero + "/roll") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
    await next.click();
    const result = await prepared;
    expect(result.ok(), (await result.text()).slice(0, 220)).toBe(true);
    const request = result.request().postDataJSON();
    expect(request).toMatchObject({ rollId, targetActorId: combatants[2]!.actorId, weaponTargeting: { ...pair, sceneId, mode: "thrown" } });
    expect(request.weaponTargeting).not.toHaveProperty("ruling");
    expect((await result.json()).rolls[0].formula).toBe("2d20kl1+4");
    const review = page.getByRole("dialog", { name: /^Review / });
    await expect(review).toContainText(summary);
    await review.getByRole("button", { name: "Commit exact action" }).click();
    await expect(review).toHaveCount(0);
    await expect(turn.locator("dl > div").filter({ hasText: "Actions left" }).locator("dd")).toHaveText("0/1");
  } finally {
    await table.remove();
  }
});
