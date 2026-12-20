import { expect, test } from "@playwright/test";
import { tableApi } from "./table-seats.js";
import { battle } from "./turn-battle.js";

test("a level five fighter can resume an Attack against another target and use Action Surge", async ({ page }, info) => {
  test.slow();
  const { table, hero, turn, preview, combatants, open, review, rollId } = await battle(page, {
    class: "Fighter", level: 5, attributes: { strength: 16, dexterity: 12 },
    resources: { actionSurge: { current: 1, max: 1, recovery: "short" } }
  }, {
    name: "Longsword",
    data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true },
  });
  try {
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

test("Sneak Attack binds an ally ruling to one target and only offers a follow-up on a hit", async ({ page }, info) => {
  test.slow();
  const { table, hero, turn, preview, action, combatants, review, rollId } = await battle(page, {
    class: "Rogue", level: 3, attributes: { strength: 10, dexterity: 16 }
  }, {
    name: "Silver dagger", data: { category: "weapon", weaponKind: "melee", damage: "1d4", damageType: "piercing",
      ability: "dexterity", properties: ["finesse", "light"], equipped: true, attackBonus: 12 },
  }, true);
  try {
    const target = preview.getByLabel("Action target actor");
    const ally = preview.getByLabel("Confirm ally for Sneak Attack");
    const follow = preview.getByRole("button", { name: "Preview Sneak Attack" });
    await target.selectOption(combatants[1]!.actorId!);
    await action.selectOption(rollId);
    await ally.check();
    await target.selectOption(combatants[2]!.actorId!);
    await expect(ally).not.toBeChecked();
    await target.selectOption(combatants[1]!.actorId!);
    await expect(ally).not.toBeChecked();
    await ally.check();
    const prepared = page.waitForResponse((response) => response.url().endsWith("/actors/" + hero + "/roll") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
    await review(rollId, "0 Actions left");
    const response = await prepared;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({
      rollId, targetActorId: combatants[1]!.actorId, sneakAttackEligible: true,
    });
    await expect(turn).toContainText("0/1");
    await expect(ally).not.toBeChecked();
    // A natural 1 is still a miss. Never retry the roll to force a particular outcome.
    const [outcome] = (await response.json()).resolution.action.metadata.criticalOutcomes;
    expect(outcome.targetActorId).toBe(combatants[1]!.actorId);
    if (outcome.outcome === "miss") {
      await expect(follow).toHaveCount(0);
      await action.selectOption("feature-sneak-attack-damage");
      await expect(preview).toContainText("unused matching predecessor");
    } else {
      expect(["hit", "critical-hit"]).toContain(outcome.outcome);
      await expect(follow).toBeVisible();
      if (process.env.OTTE_E2E_EVIDENCE === "true") {
        await follow.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("sneak-attack.png") });
      }
      await follow.click();
      await expect(action).toHaveValue("feature-sneak-attack-damage");
      await expect(preview).toContainText("Bound to exact server ticket");
      await expect(preview).toContainText(outcome.finalCritical ? "4d6" : "2d6");
      await preview.getByLabel("Apply action effect").check();
      await review("feature-sneak-attack-damage", outcome.finalCritical ? "4d6" : "2d6");
      await expect(preview).toContainText("unused matching predecessor");
    }
  } finally {
    await table.remove();
  }
});

test("a keyboard strike binds one hit, damage and remaining attack to the chosen target", async ({ page }, info) => {
  test.slow();
  const { table, hero, turn, preview, action, combatants, rollId } = await battle(page, {
    class: "Fighter", level: 5, attributes: { strength: 18, dexterity: 12 },
  }, {
    name: "Comet blade", data: { category: "weapon", weaponKind: "melee", damage: "1d8", damageType: "slashing",
      ability: "strength", attackBonus: 15, equipped: true },
  });
  try {
    const target = preview.getByLabel("Action target actor");
    const onHit = preview.getByRole("checkbox", { name: "Roll damage on a hit" });
    await action.selectOption(rollId);
    await expect(onHit).toHaveCount(0);
    await target.selectOption(combatants[1]!.actorId!);
    await onHit.check();
    await target.selectOption(combatants[2]!.actorId!);
    await expect(onHit).not.toBeChecked();
    await target.selectOption(combatants[1]!.actorId!);
    await onHit.focus();
    await page.keyboard.press("Space");
    await expect(onHit).toBeChecked();
    await page.setViewportSize({ width: 385, height: 844 });
    const prepared = page.waitForResponse((response) => response.url().endsWith("/actors/" + hero + "/roll") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    const result = await prepared;
    expect(result.ok(), (await result.text()).slice(0, 150)).toBe(true);
    expect(result.request().postDataJSON()).toMatchObject({ rollId, targetActorId: combatants[1]!.actorId, strike: true });
    const review = page.getByRole("dialog", { name: /^Review / });
    const { resolution, rolls } = await result.json();
    const hit = resolution.action.metadata.criticalOutcomes[0];
    await expect(review).toContainText("Attack result");
    await expect(review).toContainText(hit.outcome === "miss" ? "Miss" : hit.finalCritical ? "Critical hit" : "Hit");
    await expect(review).toContainText("1 attack left");
    expect(rolls).toHaveLength(hit.outcome === "miss" ? 1 : 2);
    if (hit.outcome !== "miss") await expect(review).toContainText("slashing damage");
    expect(await review.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("strike-review.png") });
    await review.getByRole("button", { name: "Commit exact action" }).click();
    await expect(review).toHaveCount(0);
    await expect(turn).toContainText("1 attack left");
    const targetSheet = await page.request.get(tableApi + "/actors/" + combatants[1]!.actorId);
    await expect(targetSheet).toBeOK();
    expect((await targetSheet.json()).data.hp.current).toBe(34 - (resolution.effects[0]?.amount ?? 0));
  } finally {
    await table.remove();
  }
});

test("a different Light weapon earns one Bonus Action attack without a positive damage modifier", async ({ page }) => {
  test.slow();
  const data = { category: "weapon", weaponKind: "melee", damage: "1d4", damageType: "piercing",
    ability: "dexterity", properties: ["light", "finesse"], equipped: true, attackBonus: 12 };
  const { table, hero, turn, preview, action, combatants, review, rollId, second } = await battle(page, {
    class: "Fighter", level: 1, attributes: { strength: 10, dexterity: 16 },
  }, { name: "Iron knife", data }, false, { name: "Silver knife", data });
  try {
    const extra = preview.getByLabel("Use Light extra attack");
    const other = "item-" + second!.id;
    await preview.getByLabel("Action target actor").selectOption(combatants[1]!.actorId!);
    await action.selectOption(other + "-attack");
    await expect(extra).toHaveCount(0);
    await review(rollId, "0 Actions left");
    await expect(turn).toContainText("0/1");
    await expect(extra).toHaveCount(0);
    await action.selectOption(other + "-attack");
    await extra.check();
    const prepared = page.waitForResponse((response) => response.url().endsWith("/actors/" + hero + "/roll") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
    await review(other + "-attack", "0 Actions left");
    const response = await prepared;
    expect(response.request().postDataJSON()).toMatchObject({ lightExtraAttack: true });
    const { resolution } = await response.json();
    expect(resolution.action.kind).toBe("bonusAction");
    await expect(turn).toContainText("Bonus actionUsed");
    await expect(extra).toHaveCount(0);
    const [outcome] = resolution.action.metadata.criticalOutcomes;
    if (outcome.outcome !== "miss") {
      await action.selectOption(other + "-damage");
      await expect(preview).toContainText("Bound to exact server ticket");
      await expect(preview).toContainText("damage omits a positive ability modifier");
      const hit = page.waitForResponse((response) => response.url().endsWith("/actors/" + hero + "/roll") &&
        response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
      await review(other + "-damage", outcome.finalCritical ? "2d4" : "1d4");
      expect((await (await hit).json()).resolution.rolls[0].formula).toBe(outcome.finalCritical ? "2d4" : "1d4");
    }
  } finally {
    await table.remove();
  }
});
