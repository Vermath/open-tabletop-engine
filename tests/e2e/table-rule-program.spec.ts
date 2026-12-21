import { expect, test } from "@playwright/test";
import type { Actor, Scene, TableRules } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign } from "./table-seats.js";

test("a GM adapts Frostbite, approves the real turn, then undoes and replays the exact dice", async ({ page, browser }, info) => {
  test.slow();
  const name = "Winter table " + crypto.randomUUID().slice(0, 6);
  const campaign = await temporaryChat(page, name);
  const player = await browser.newPage();
  const dialog = page.getByRole("dialog", { name: "Table tools", exact: true });
  const rules = campaign.url + "/table-rules";
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const select = (name: string) => dialog.getByRole("combobox", { name, exact: true });
  const snapshot = async () => {
    const response = await page.request.get(rules);
    await expect(response).toBeOK();
    return response.json() as Promise<TableRules>;
  };
  const post = async (url: string, data: object) => {
    const response = await page.request.post(url, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json();
  };
  const capture = async (file: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(file + ".png"), animations: "disabled" });
  };
  async function open() {
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await page.getByRole("button", { name: "Table tools", exact: true }).click();
    await dialog.getByRole("tab", { name: "Rules" }).click();
  }
  try {
    await campaign.invitePlayer(player);
    const { actor } = await post(campaign.url + "/systems/dnd-5e-srd/characters", {
      templateId: "fighter", name: "Aspen", ownerUserId: "usr_demo_player",
    }) as { actor: Actor };
    const scenes = await page.request.get(campaign.url + "/scenes");
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    const token = await placeSceneToken(page.request, scene.id, {
      name: actor.name, actorId: actor.id, ownerUserIds: ["usr_demo_player"],
    });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(campaign.live);
    await open();
    await button("Use Frostbite").click();
    await expect(select("Gameplay event")).toHaveValue("weaponHit");
    await select("Source").selectOption(actor.id);
    await expect(select("Item, spell or action")).toBeVisible();
    await select("Gameplay event").selectOption("turnStart");
    await select("Apply to").selectOption("source");
    await dialog.getByRole("textbox", { name: "Rule name" }).fill("Winter’s bite");
    await capture("winter-source");
    await button("Move effect 2 up").click();
    await expect(select("Effect 1")).toHaveValue("speed");
    await button("Add test").click();
    await select("Test 2").selectOption("hp");
    await dialog.getByRole("spinbutton", { name: "HP at or below (%)" }).fill("100");
    await button("Add effect").click();
    await select("Effect 3").selectOption("heal");
    await button("Remove effect 3").click();
    const dice = dialog.getByRole("textbox", { name: "Amount or dice" });
    await dice.fill("1d1000");
    await expect(button("Save draft")).toBeDisabled();
    await dice.fill("1d4+1");
    await capture("winter-sequence");
    await expect(dialog).toContainText("Draft saved on this device");
    await button("Back from rule editor").click();
    expect((await snapshot()).rules).toEqual([]);
    await button("Use Frostbite").click();
    await expect(dice).toHaveValue("1d4+1");
    await expect(select("Source")).toHaveValue(actor.id);
    await page.setViewportSize({ width: 320, height: 720 });
    await select("Effect 1").focus();
    await capture("winter-phone");
    expect(await dialog.getByRole("tabpanel").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await button("Save draft").click();
    await expect(dialog).toContainText("No immunity to cold");
    await expect(dialog).toContainText("Speed -10 ft");
    await expect(dialog).toContainText("1d4+1 cold damage");
    await button("Arm rule").click();
    await expect(button("Disable rule")).toBeVisible();
    expect((await player.request.get(rules)).status()).toBe(403);
    const current = await page.request.get(campaign.url);
    await post(campaign.url + "/combats", {
      combatants: [{ id: "first", actorId: actor.id, tokenId: token.id, name: actor.name, initiative: 14, defeated: false }],
      expectedUpdatedAt: (await current.json()).updatedAt,
    });
    await expect(dialog).toContainText("Applies to Aspen");
    await page.setViewportSize({ width: 1366, height: 900 });
    await capture("winter-approval");
    await button("Approve and run").click();
    await expect(button("Undo effects")).toBeEnabled();
    const event = (await snapshot()).history[0]!;
    expect(event.rolls).toMatchObject([{ formula: "1d4+1", total: expect.any(Number) }]);
    await dialog.getByText("Dice results", { exact: false }).click();
    await capture("winter-history");
    await button("Undo effects").click();
    await button("Confirm undo").click();
    await expect(button("Replay effects")).toBeEnabled();
    await page.reload();
    await open();
    await button("Replay effects").click();
    await button("Confirm replay").click();
    await expect(button("Undo effects")).toBeEnabled();
    const after = (await snapshot()).history[0]!;
    expect(after.rolls).toEqual(event.rolls);
    expect(after.changes).toEqual(event.changes);
    const visible = await player.request.get(campaign.url + "/snapshot");
    await expect(visible).toBeOK();
    expect(await visible.text()).not.toContain("Winter’s bite");
  } finally {
    await player.close();
    await campaign.remove();
  }
});
