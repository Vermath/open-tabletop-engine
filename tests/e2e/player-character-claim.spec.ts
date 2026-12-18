import { expect, test } from "@playwright/test";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("an invited player claims a GM-prepared character, reconnects to its token and rolls from its sheet", async ({ page, browser }) => {
  test.slow();
  const name = "Claimant " + Date.now();
  const email = `claim-${Date.now()}@example.test`;
  const table = "Claim " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, table, "dnd-5e-srd");
  const context = await browser.newContext();
  try {
    const create = async (url: string, data: object) => {
      const response = await page.request.post(url, { data, headers: { "idempotency-key": crypto.randomUUID() } });
      await expect(response).toBeOK();
      return response.json();
    };
    const { actor } = await create(campaign.url + "/systems/dnd-5e-srd/characters", { templateId: "fighter", name });
    const scenes = await page.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as { id: string; active: boolean; updatedAt: string }[]).find(entry => entry.active)!;
    const created = await create(tableApi + "/scenes/" + scene.id + "/tokens", {
      name, actorId: actor.id, x: 80, y: 80, ownerUserIds: ["usr_demo_gm"], expectedUpdatedAt: scene.updatedAt,
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, table);
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    const manage = page.getByRole("region", { name: "Manage workspace panel" });
    await manage.getByRole("button", { name: /^People\b/ }).click();
    await manage.getByRole("button", { name: "Offer " + name, exact: true }).click();
    await expect(manage.getByRole("button", { name: "Withdraw " + name, exact: true })).toBeVisible();
    await manage.getByRole("textbox", { name: "Invite email", exact: true }).fill(email);
    await manage.getByRole("combobox", { name: "Invite role" }).selectOption("player");
    await manage.getByRole("button", { name: "Invite", exact: true }).click();
    const invite = await manage.locator('input[aria-label="Invite token"][readonly]').inputValue();

    const player = await context.newPage();
    await player.goto("/join?invite=" + encodeURIComponent(invite));
    await player.getByRole("textbox", { name: "Join email" }).fill(email);
    await player.getByRole("textbox", { name: "Display name" }).fill("Invited player");
    await player.getByLabel("Join password").fill("correct horse battery staple");
    await player.getByRole("button", { name: "Accept Invite" }).click();
    const choice = player.getByRole("button", { name: "Claim " + name, exact: true });
    await expect(choice).toBeVisible();
    await choice.click();
    const token = player.locator(`button[data-token-id="${created.id}"]`);
    await expect(token).toHaveAttribute("aria-pressed", "true");
    await expect(player.getByRole("region", { name: "Choose your character" })).toHaveCount(0);
    await player.reload();
    await expect(token).toHaveAttribute("aria-pressed", "true");
    const rollResponse = player.waitForResponse((response) => {
      const request = response.request();
      if (request.method() !== "POST" || !response.url().endsWith(`/actors/${actor.id}/roll`)) return false;
      const body = request.postDataJSON();
      return body.rollId === "ability-strength" && body.commit !== false && body.prepare !== true;
    });
    await player.getByRole("button", { name: /Roll Strength check/ }).click();
    const roll = await rollResponse;
    expect(roll.status(), await roll.text()).toBe(200);
    expect((await roll.json()).roll.total).toEqual(expect.any(Number));
  } finally {
    await context.close();
    await campaign.remove();
  }
});
