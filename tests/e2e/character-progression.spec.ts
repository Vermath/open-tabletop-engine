import { expect, test } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, tableApi } from "./table-seats.js";

test("a player plans levels before earning XP and reviews new class spells before advancing", async ({ page: gm, browser }, info) => {
  test.slow();
  const table = "Wayfarers " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage();
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  try {
    await campaign.invitePlayer(player);
    const ownerUserId = "usr_demo_player";
    const system = campaign.url + "/systems/dnd-5e-srd";
    const created = await gm.request.post(system + "/characters", {
      data: { templateId: "monk", name: "Tide runner", ownerUserId }, headers: headers(),
    });
    await expect(created).toBeOK();
    const { actor } = await created.json() as { actor: Actor };
    const scenes = await gm.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    await placeSceneToken(gm.request, scene.id, { name: actor.name, actorId: actor.id, ownerUserIds: [ownerUserId], x: 150, y: 150 });

    const writes: string[] = [];
    player.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/actors/" + actor.id + "/")) writes.push(new URL(request.url()).pathname);
    });
    const dialog = player.getByRole("dialog", { name: "Level up actor" });
    const plan = dialog.getByRole("region", { name: "Plan character levels" });
    const openPlan = async (reload = false) => {
      if (reload) await player.reload();
      else await player.goto(campaign.live);
      await expectCurrentCampaign(player, table);
      await player.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: actor.name }).click();
      await player.getByRole("button", { name: "Plan levels" }).click();
      await expect(plan).toBeVisible();
    };
    await openPlan();
    const nextClass = plan.getByLabel("Class at level 2", { exact: true });
    await nextClass.selectOption({ label: "Wizard" });
    await expect(plan).toContainText("Wizard needs Intelligence 13");
    await nextClass.selectOption({ label: "Druid" });
    await expect(plan).toContainText("Spell slots");
    await expect(plan.getByRole("button", { name: "Use level 2 choices" })).toBeDisabled();
    await plan.getByLabel("Preview level").selectOption("4");
    await expect(plan.getByLabel("Planned Druid subclass")).toBeVisible();
    await plan.getByLabel("Planned Druid subclass").selectOption({ index: 1 });
    await plan.getByLabel("Preview level").selectOption("5");
    await plan.getByLabel("Planned feat for Druid 4").selectOption("ability-score-improvement");
    await plan.getByLabel("Planned Constitution increase").fill("2");
    await expect(plan).toContainText("Draft saved on this device.");
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("build-plan.png") });

    await plan.getByLabel("Preview level").selectOption("6");
    await plan.getByLabel("Class at level 6", { exact: true }).selectOption({ label: "Fighter" });
    const plannedStyle = plan.getByLabel("Planned Fighting Style");
    await plannedStyle.selectOption("two-weapon-fighting");
    await expect(plan).toContainText("Fighting Style: Two-Weapon Fighting");
    const actorUrl = tableApi + "/actors/" + actor.id;
    const latest = await gm.request.get(actorUrl);
    await expect(latest).toBeOK();
    const before = await latest.json() as Actor;
    expect(before.data.level).toBe(1);
    expect(writes).toEqual([]);
    await expect(await gm.request.patch(actorUrl, {
      data: { expectedUpdatedAt: before.updatedAt, data: { ...before.data, xp: 300 }, manualOverrideReason: "Milestone award" },
      headers: headers(),
    })).toBeOK();

    await openPlan(true);
    await expect(plan).toContainText("Draft restored from this device.");
    await expect(nextClass).toHaveValue("druid");
    await plan.getByLabel("Preview level").selectOption("6");
    await expect(plannedStyle).toHaveValue("two-weapon-fighting");
    await plan.getByLabel("Preview level").selectOption("5");
    await expect(plan.getByLabel("Planned Constitution increase")).toHaveValue("2");
    await plan.getByRole("button", { name: "Use level 2 choices" }).click();
    await expect(dialog.getByLabel("Multiclass into")).toHaveValue("Druid");
    await expect(dialog.getByRole("radio", { name: /Fixed average/ })).toBeChecked();
    const select = async (name: string, count: number) => {
      const options = dialog.getByRole("group", { name, exact: true }).getByRole("checkbox");
      for (let index = 0; index < count; index++) await options.nth(index).check();
    };
    await select("Druid new cantrips", 2);
    await select("Druid prepared spells", 4);
    expect(writes).toEqual([]);
    await dialog.getByRole("button", { name: "Review advancement" }).click();
    const review = dialog.getByRole("region", { name: "Advancement review step" });
    await expect(review).toContainText("Druid level 1");
    await expect(review).not.toContainText("None selected");
    expect(writes.map((path) => path.split("/").at(-1))).toEqual(["rules-preview"]);
    await review.getByLabel("Confirm advancement review").check();
    const committed = player.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/actors/" + actor.id + "/advance"));
    await dialog.getByRole("button", { name: "Multiclass", exact: true }).last().click();
    const result = await committed;
    expect(result.ok()).toBe(true);
    const advanced = (await result.json()).actor as Actor;
    expect(advanced.data).toMatchObject({
      classes: [{ className: "Monk", level: 1 }, { className: "Druid", level: 1 }],
      level: 2, hp: { max: 17 }, spellcasting: { preparedSpellCapacityByClass: { Druid: { capacity: 4 } } },
    });
    await expect(dialog).toBeHidden();
    await player.getByRole("button", { name: "Plan levels" }).click();
    await dialog.getByRole("button", { name: "Keep future choices" }).click();
    await expect(plan.getByLabel("Class at level 3", { exact: true })).toHaveValue("druid");
    await plan.getByLabel("Preview level").selectOption("5");
    await expect(plan.getByLabel("Planned Constitution increase")).toHaveValue("2");
    await plan.getByLabel("Preview level").selectOption("6");
    await expect(plannedStyle).toHaveValue("two-weapon-fighting");
    await plan.getByRole("button", { name: "Discard plan" }).click();
    await expect(plan.getByRole("button", { name: "Discard plan" })).toHaveCount(0);
    expect(writes.map((path) => path.split("/").at(-1))).toEqual(["rules-preview", "advance"]);
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("a legacy Wizard restores only missing book entries and resumes the exact review after reload", async ({ page }) => {
  const table = "Bookbinders " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(page, table);
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  try {
    const created = await page.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      data: { templateId: "wizard", name: "Reed keeper", ownerUserId: "usr_demo_gm" }, headers: headers(),
    });
    await expect(created).toBeOK();
    const { actor } = await created.json() as { actor: Actor };
    await expect(await page.request.patch(tableApi + "/actors/" + actor.id, {
      data: { expectedUpdatedAt: actor.updatedAt, data: { ...actor.data, xp: 300 }, manualOverrideReason: "Milestone award" },
      headers: headers(),
    })).toBeOK();
    const scenes = await page.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    await placeSceneToken(page.request, scene.id, { name: actor.name, actorId: actor.id, ownerUserIds: ["usr_demo_gm"], x: 150, y: 150 });
    const dialog = page.getByRole("dialog", { name: "Level up actor" });
    const open = async () => {
      await expectCurrentCampaign(page, table);
      await page.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: actor.name }).click();
      await page.getByRole("button", { name: "Level Up", exact: true }).click();
      await expect(dialog).toBeVisible();
    };
    await page.goto(campaign.live);
    await open();
    await dialog.getByRole("radio", { name: /Fixed average/ }).check();
    const group = (name: string) => dialog.getByRole("group", { name: "Wizard " + name, exact: true });
    const choose = async (name: string, count: number) => {
      const checkboxes = group(name).getByRole("checkbox");
      for (let index = 0; index < count; index++) await checkboxes.nth(index).check();
    };
    await expect(group("spellbook recovery")).toContainText("Restore 5 missing spells");
    await expect(group("spellbook recovery").getByRole("checkbox", { name: /^Shield Level/ })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Review advancement" })).toBeDisabled();
    await choose("spellbook recovery", 5);
    await choose("spellbook additions", 2);
    await choose("prepared spells", 5);
    await dialog.getByRole("button", { name: "Review advancement" }).click();
    const review = dialog.getByRole("region", { name: "Advancement review step" });
    await expect(review).toContainText("Restored spells");
    const exact = await review.getByLabel("Reviewed spell advancement").innerText();
    await page.reload();
    await open();
    await dialog.getByRole("button", { name: "Resume saved advancement" }).click();
    await expect(review.getByLabel("Reviewed spell advancement")).toHaveText(exact, { useInnerText: true });
    await review.getByLabel("Confirm advancement review").check();
    const committed = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/actors/" + actor.id + "/advance"));
    await dialog.getByRole("button", { name: "Level Up", exact: true }).click();
    const result = await committed;
    expect(result.ok()).toBe(true);
    const { data } = (await result.json()).actor;
    expect(data.level).toBe(2);
    expect(data.spellcasting.spellbookSpells).toContain("shield");
    expect(new Set(data.spellcasting.spellbookSpells).size).toBe(8);
    expect(data.spellcasting.preparedSpells).toHaveLength(5);
  } finally {
    await campaign.remove();
  }
});
