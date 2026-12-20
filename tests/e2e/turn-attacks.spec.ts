import { expect, test, type Page } from "@playwright/test";
import type { Actor, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

async function battle(page: Page, data: Actor["data"], weapon: Pick<Item, "name" | "data">, ally = false) {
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
    return { table, hero, turn, preview, action, combatants, open, review, rollId: "item-" + item.id + "-attack" };
  } catch (error) {
    await table.remove();
    throw error;
  }
}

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
