import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, tableApi } from "./table-seats.js";

const button = (scope: Locator | Page, name: string) => scope.getByRole("button", { name, exact: true });
const headers = () => ({ "idempotency-key": randomUUID() });

test("an invited player makes a hero on a phone and takes a prepared position without a GM decision", async ({ page: gm, browser }, info) => {
  test.setTimeout(120_000);
  const name = "New crew " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, name);
  const player = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const capture = async (label: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath(label + ".png"), animations: "disabled" });
  };
  try {
    const create = async (url: string, data: object) => {
      const response = await gm.request.post(url, { data, headers: headers() });
      await expect(response).toBeOK();
      return response.json();
    };
    const { actor } = await create(campaign.url + "/systems/dnd-5e-srd/characters", {
      templateId: "wizard", name: "Reserve wizard", ownerUserId: "usr_demo_gm",
    });
    const scenes = await gm.request.get(campaign.url + "/scenes");
    const scene = (await scenes.json()).find((row: { active: boolean }) => row.active);
    const token = await create(tableApi + "/scenes/" + scene.id + "/tokens", {
      name: actor.name, actorId: actor.id, x: 80, y: 80, expectedUpdatedAt: scene.updatedAt,
    });
    await create(campaign.url + "/actors/" + actor.id + "/claim-offer", { offered: true, expectedUpdatedAt: actor.updatedAt });
    for (const [index, templateId] of ["fighter", "cleric", "rogue"].entries()) {
      const { actor: spare } = await create(campaign.url + "/systems/dnd-5e-srd/characters", {
        templateId, name: "Reserve " + templateId, ownerUserId: "usr_demo_gm",
      });
      const current = await gm.request.get(tableApi + "/scenes/" + scene.id);
      await create(tableApi + "/scenes/" + scene.id + "/tokens", {
        name: spare.name, actorId: spare.id, x: 160 + 80 * index, y: 80, expectedUpdatedAt: (await current.json()).updatedAt,
      });
      await create(campaign.url + "/actors/" + spare.id + "/claim-offer", { offered: true, expectedUpdatedAt: spare.updatedAt });
    }
    await gm.goto(campaign.live + "/panel/compendium");
    await expectCurrentCampaign(gm, name);
    const policy = gm.getByRole("region", { name: "Validation and DM approval" });
    const selector = policy.getByRole("combobox", { name: "First character" });
    await expect(selector).toHaveValue("plan");
    await selector.selectOption("position");
    await policy.getByRole("combobox", { name: "Starting level for player XP" }).selectOption("3");
    await button(policy, "Save policy").click();
    await expect(policy).toContainText("starting XP for level 3");
    if (process.env.OTTE_E2E_EVIDENCE === "true") await policy.locator(".character-review-policy").screenshot({ path: info.outputPath("policy.png") });
    await campaign.invitePlayer(player);
    const sent: string[] = [];
    player.on("request", request => {
      if (request.method() === "POST" && /\/(characters|character-plans|claim)$/.test(request.url())) sent.push(request.url());
    });
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, name);
    const choices = player.getByRole("region", { name: "Choose your character" });
    await expect(button(choices, "Claim Reserve wizard")).toBeVisible();
    await capture("entry");
    await button(choices, "Create a character").click();
    const panel = player.getByRole("dialog", { name: "Character creator", exact: true });
    await panel.getByRole("radio", { name: /^Fighter/ }).click();
    await button(panel, "Quick build").click();
    await panel.getByRole("textbox", { name: "Character name" }).fill("River Moss");
    await expect(panel.getByRole("combobox", { name: "Character owner" })).toHaveCount(0);
    await expect(button(panel, "Send to GM")).toHaveCount(0);
    const choose = panel.getByRole("combobox", { name: "Starting position" });
    await expect(button(panel, "Create character")).toBeDisabled();
    await expect(choose.getByRole("option")).toHaveCount(5);
    await choose.selectOption({ label: actor.name });
    await expect(button(panel, "Create character")).toBeEnabled();
    await choose.scrollIntoViewIfNeeded();
    await capture("position");
    const posted = player.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/characters"));
    await button(panel, "Create character").click();
    const response = await posted;
    expect(response.status(), (await response.text()).slice(0, 200)).toBe(200);
    const hero = (await response.json()).actor;
    expect(hero).toMatchObject({ name: "River Moss", ownerUserId: "usr_demo_player", data: { level: 1, xp: 900 } });
    await expect(panel).toHaveCount(0);
    await expect(choices).toHaveCount(0);
    await capture("assigned");
    expect(sent).toHaveLength(1);
    const snapshot = await (await player.request.get(campaign.url + "/snapshot")).json();
    expect(snapshot.tokens).toContainEqual(expect.objectContaining({ id: token.id, name: hero.name, actorId: hero.id, x: 80, y: 80 }));
    expect(snapshot.characterPlans).toEqual([]);
    const remaining = await gm.request.get(campaign.url + "/character-claims");
    expect((await remaining.json()).filter((row: { offered: boolean }) => row.offered)).toHaveLength(3);
    await player.setViewportSize({ width: 1366, height: 900 });
    await player.reload();
    await expectCurrentCampaign(player, name);
    await player.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: hero.name }).click();
    await expect(button(player, "Level Up")).toBeEnabled();
    await capture("play");
    const advance = player.getByRole("dialog", { name: "Level up actor" });
    for (const level of [2, 3]) {
      await button(player, "Level Up").click();
      await advance.getByRole("radio", { name: /Fixed average/ }).check();
      if (level === 3) await advance.getByLabel("Advancement subclass").selectOption({ label: "Champion" });
      await button(advance, "Review advancement").click();
      await advance.getByLabel("Confirm advancement review").check();
      const applied = player.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/actors/" + hero.id + "/advance"));
      await button(advance, "Level Up").click();
      const result = await applied;
      expect(result.status(), (await result.text()).slice(0, 250)).toBe(200);
      expect((await result.json()).actor.data.level).toBe(level);
      await expect(advance).toBeHidden();
    }
    const rolled = player.waitForResponse(r => {
      const req = r.request();
      if (req.method() !== "POST" || !r.url().endsWith("/actors/" + hero.id + "/roll")) return false;
      return req.postDataJSON().commit !== false && req.postDataJSON().prepare !== true;
    });
    await player.getByRole("button", { name: /Roll Strength check/ }).click();
    expect((await (await rolled).json()).roll.total).toEqual(expect.any(Number));
    await capture("level3");
  } finally {
    await player.close();
    await campaign.remove();
  }
});
