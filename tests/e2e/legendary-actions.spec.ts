import { expect, test, type Browser, type Page } from "@playwright/test";
import type { Actor, Combat, Dnd5eSrdLegendaryActionSpendResult, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

async function duel(page: Page, browser: Browser, run: (context: {
  player: Page; hero: Actor; monster: Actor; combat: Combat; title: string; url: string;
}) => Promise<void>, threatId = "aboleth") {
  const name = "Flooded cave " + crypto.randomUUID().slice(0, 6);
  const table = await temporaryChat(page, name);
  const player = await browser.newPage();
  const post = async <T>(path: string, data: object) => {
    const response = await page.request.post(table.url + path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json() as Promise<T>;
  };
  const version = async () => (await (await page.request.get(table.url)).json()).updatedAt;
  const open = async (seat: Page) => {
    await seat.goto(table.live);
    await expectCurrentCampaign(seat, name);
    await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(seat, "Combat");
    await expect(seat.getByLabel("Combat summary")).toContainText("2 combatants");
  };
  try {
    await table.invitePlayer(player);
    const hero = await post<Actor>("/actors", {
      name: "Bran", type: "character", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_player",
      expectedUpdatedAt: await version(), data: {
        class: "Fighter", level: 3, hp: { current: 40, max: 40 }, hitDice: { current: 3, max: 3, size: "d10" },
        attributes: { strength: 16, dexterity: 12, constitution: 16, intelligence: 10, wisdom: 11, charisma: 9 },
      },
    });
    const { actor: monster } = await post<{ actor: Actor }>("/systems/dnd-5e-srd/monsters", {
      threatId, name: "The Pale One", ownerUserId: "usr_demo_gm",
    });
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((row) => row.active)!;
    const combatants: Combat["combatants"] = [];
    for (const [i, actor] of [hero, monster].entries()) {
      const token = await placeSceneToken(page.request, scene.id, {
        name: actor.name, actorId: actor.id, disposition: i ? "hostile" : "friendly", x: 150 + 50 * i, y: 150,
      });
      combatants.push({ id: "duel-" + i, actorId: actor.id, tokenId: token.id, name: actor.name, initiative: 18 - i, defeated: false });
    }
    const combat = await post<Combat>("/combats", { expectedUpdatedAt: await version(), combatants });
    await Promise.all([open(page), open(player)]);
    await run({ player, hero, monster, combat, title: name, url: table.url });
  } finally {
    await player.close();
    await table.remove();
  }
}

test("the GM resolves a last-chance legendary strike in a duel and recharges in the lair", async ({ page, browser }, info) => {
  test.slow();
  await duel(page, browser, async ({ player, hero, monster, combat }) => {
    const title = /The Pale One · Last chance before recharge/;
    await expect(player.getByText(title)).toHaveCount(0);
    await page.getByText(title).click();
    const prompt = page.getByRole("article", { name: "The Pale One legendary action prompt" });
    await prompt.getByRole("checkbox", { name: /In lair/ }).check();
    await prompt.getByLabel("The Pale One legendary action option").selectOption("Lash");
    await prompt.getByRole("combobox", { name: "Resolve", exact: true }).selectOption("Tentacle");
    await prompt.getByRole("combobox", { name: "Attack target" }).selectOption(hero.id);
    await prompt.getByRole("combobox", { name: "Attack roll" }).selectOption("advantage");
    const route = tableRoute(tableApi + "/combats/" + combat.id + "/legendary-actions/" + monster.id + "/spend");
    const receipt = page.waitForResponse((row) => route(row.url()) && row.request().method() === "POST");
    await prompt.getByRole("button", { name: "Spend 1 and roll Tentacle" }).click();
    const response = await receipt;
    expect(response.ok(), await response.text()).toBe(true);
    const { use } = await response.json() as Dnd5eSrdLegendaryActionSpendResult;
    expect(use).toMatchObject({ maximumUses: 4, remainingUses: 3, strike: { targetActorId: hero.id, mode: "advantage" } });
    const strike = use.strike!;
    const result = page.getByRole("article", { name: "Legendary attack result" });
    await expect(result).toContainText(strike.total + " vs AC " + strike.armorClass);
    await expect(page.getByText(title)).toHaveCount(0);
    if (strike.hit) {
      await expect(result.getByLabel("Typed damage amount")).toHaveValue(String(strike.components[0]!.amount));
      await expect(result.getByLabel("Typed damage type")).toHaveValue("bludgeoning");
    } else {
      await expect(result).toContainText("Miss");
      await expect(result.getByLabel("Typed damage amount")).toHaveCount(0);
    }
    await expect(player.getByRole("article", { name: "Legendary attack result" })).toHaveCount(0);
    expect((await (await player.request.get(tableApi + "/actors/" + hero.id)).json()).data.hp.current).toBe(40);
    await result.getByRole("button", { name: /^Close/ }).click();

    const next = page.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" });
    await next.click();
    await expect(player.getByText("The Pale One is up", { exact: true })).toBeVisible();
    await next.click();
    await expect(page.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
    await page.getByText(title).click();
    await expect(prompt).toContainText("Legendary action available (4/4)");
    await expect(prompt.getByRole("checkbox", { name: /In lair/ })).toHaveCount(0);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("recharged.png") });
  });
});

test("a spent Rock gets one private verified recharge check on the ape's next turn", async ({ page, browser }, info) => {
  test.slow();
  await duel(page, browser, async ({ player, hero, monster, combat, url }) => {
    const next = page.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" });
    const receipt = page.getByRole("region", { name: "Monster recharge" });
    await next.click();
    await expect(page.getByText("The Pale One is up", { exact: true })).toBeVisible();
    await expect(receipt).toHaveCount(0);

    await selectInspectorPanel(page, "Actors");
    const token = combat.combatants.find(member => member.actorId === monster.id)!;
    await page.locator('[data-token-id="' + token.tokenId + '"]').click();
    await page.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = page.getByRole("region", { name: "Actor action sheet" });
    await sheet.getByLabel("Choose an action", { exact: true }).selectOption("monster-rock-attack");
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    await preview.getByLabel("Action target actor").selectOption(hero.id);
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    const review = page.getByRole("dialog", { name: /^Review / });
    await review.getByRole("button", { name: "Commit exact action" }).click();
    await expect(review).toHaveCount(0);

    // Begin the round on Bran. Removing the current participant moves
    // focus to the ape without starting its turn. Restoring Bran preserves
    // that focus, so a GM needs the d6 already rolled at the table.
    const patch = async (before: Combat, change: Partial<Combat>) => {
      const response = await page.request.patch(tableApi + "/combats/" + before.id, {
        headers: { "idempotency-key": crypto.randomUUID() },
        data: { expectedUpdatedAt: before.updatedAt, ...change },
      });
      await expect(response).toBeOK();
      return response.json() as Promise<Combat>;
    };
    const current = (await (await page.request.get(url + "/combats")).json() as Combat[]).find(row => row.id === combat.id)!;
    const round = await patch(current, { round: 2, turnIndex: 0 });
    const alone = await patch(round, { combatants: round.combatants.filter(member => member.actorId !== hero.id) });
    const corrected = await patch(alone, { combatants: round.combatants });
    expect(corrected.combatants[corrected.turnIndex]?.actorId).toBe(monster.id);
    await expect(player.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
    await expect(player.getByText("The Pale One is up", { exact: true })).toBeVisible();
    await expect(player.getByLabel("Combat summary")).toContainText("2 combatants");
    await sheet.getByLabel("Choose an action", { exact: true }).selectOption("monster-rock-attack");
    await preview.getByLabel("Action target actor").selectOption(hero.id);
    const override = preview.getByText("Use a table roll for Rock", { exact: true });
    await override.click();
    const tableDie = preview.getByLabel("Recharge d6");
    await tableDie.selectOption("6");
    await expect(preview).toContainText("GM table roll · 6");
    await override.click();
    await expect(preview).toContainText("not recharged");
    await override.click();
    await expect(tableDie).toHaveValue("");
    await tableDie.selectOption("6");
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    await expect(review).toContainText("GM table roll · 6");
    await review.getByRole("button", { name: "Commit exact action" }).click();
    await expect(review).toHaveCount(0);
    await expect(override).toHaveCount(0);

    await selectInspectorPanel(page, "Combat");
    await next.click();
    await expect(player.getByText("Bran is up", { exact: true })).toBeVisible();
    await next.click();
    await expect(player.getByText("The Pale One is up", { exact: true })).toBeVisible();
    await expect(receipt).toContainText("Rock · Recharge 6");
    await expect(receipt).toContainText(/Rolled (?:[1-5] on 1d6 · Did not recharge|6 on 1d6 · Recharged)/);
    await expect(player.getByRole("region", { name: "Monster recharge" })).toHaveCount(0);
    const verify = receipt.getByRole("button", { name: "Verify Rock recharge" });
    const proof = page.waitForResponse(response => response.url().endsWith("/verify") && response.request().method() === "GET");
    await verify.click();
    const result = await (await proof).json();
    expect(result).toMatchObject({ formula: "1d6", verified: true });
    await expect(receipt).toContainText("Die verified");
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("recharge-check.png") });
    await page.reload();
    await selectInspectorPanel(page, "Combat");
    await expect(receipt).toContainText("Rolled " + result.expected.total + " on 1d6");
    const restored = page.waitForResponse(response => response.url().endsWith("/" + result.rollId + "/verify"));
    await verify.click();
    expect((await restored).ok()).toBe(true);
  }, "ape");
});

test("a lair draft survives reload, targets reviewed damage, then shares future triggers only", async ({ page, browser }, info) => {
  test.slow();
  await duel(page, browser, async ({ player, hero, title, url }) => {
    const heading = /Lair & regional mechanics/;
    const editor = page.getByRole("form", { name: "Environment editor" });
    await page.getByText(heading).click();
    await editor.getByRole("button", { name: "Use flood example" }).click();
    await editor.getByLabel("Damage dice or amount").fill("6");
    await editor.getByLabel("Every N rounds").fill("2");
    await expect(page.getByText("Draft saved on this device.", { exact: true })).toBeVisible();
    await page.reload();
    await expectCurrentCampaign(page, title);
    await selectInspectorPanel(page, "Combat");
    await expect(editor.getByLabel("Name", { exact: true })).toHaveValue("Flooded chamber");
    await expect(editor.getByLabel("Damage dice or amount")).toHaveValue("6");
    await editor.getByRole("button", { name: "Add mechanic" }).click();
    const cue = page.getByRole("button", { name: "Before this turn · Flooded chamber" });
    await cue.click();
    const rule = page.getByRole("article", { name: "Flooded chamber", exact: true });
    await expect(rule).toBeFocused();
    await expect(rule).toContainText("every 2 rounds");
    await rule.getByRole("button", { name: "Trigger · Freezing spray" }).click();
    const review = page.getByRole("region", { name: "Environment damage" });
    await expect(cue).toHaveCount(0);
    await expect(review.getByLabel("Typed damage amount")).toHaveValue("6");
    await expect(review.getByLabel("Typed damage type")).toHaveValue("cold");
    await expect(review.getByLabel("Damage recipients")).toContainText("Recipients · 0");
    await review.getByRole("checkbox", { name: /^Bran/ }).check();
    await review.getByLabel("Damage for Bran").selectOption("half");
    await review.getByRole("button", { name: "Review typed damage" }).click();
    await review.getByLabel("Confirm exact typed damage review").check();
    const hp = async () => (await (await player.request.get(tableApi + "/actors/" + hero.id)).json()).data.hp.current;
    expect(await hp()).toBe(40);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("review-freezing-spray.png") });
    await review.getByRole("button", { name: "Apply typed damage" }).click();
    await expect(review).toHaveCount(0);
    await expect.poll(hp).toBe(37);
    const audience = async () => {
      const response = await player.request.get(url + "/snapshot");
      await expect(response).toBeOK();
      expect(await response.text()).not.toContain("Flooded chamber");
    };
    await audience();

    await rule.getByRole("button", { name: "Edit", exact: true }).click();
    await editor.getByLabel("Name", { exact: true }).fill("Canal surge");
    await editor.getByLabel("Visibility").selectOption("public");
    await editor.getByRole("button", { name: "Save mechanic" }).click();
    const published = page.getByRole("article", { name: "Canal surge", exact: true });
    await expect(published).toContainText("Public");
    await expect(player.getByRole("article", { name: "Canal surge", includeHidden: true })).toHaveCount(1);
    await player.getByText(heading).click();
    await expect(player.getByText(/Trigger history/)).toHaveCount(0);
    await published.getByRole("button", { name: "Trigger again · Backwash" }).click();
    await player.getByText("Trigger history · 1", { exact: true }).click();
    await expect(player.getByText("Round 1 · Canal surge · Backwash", { exact: true })).toBeVisible();
    await expect(player.getByRole("form", { name: "Environment editor" })).toHaveCount(0);
    await audience();
  });
});
