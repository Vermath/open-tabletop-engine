import { expect, test, type Page } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

const panel = (seat: Page) => seat.locator("section.controlled-creatures-panel");

async function reviewOwl(seat: Page, tokenId: string) {
  await selectInspectorPanel(seat, "Actors");
  await seat.locator('[data-token-id="' + tokenId + '"]').click();
  const inspector = seat.locator(".inspector");
  await expect(inspector.getByRole("group", { name: "Core statistics and rolls" })).toBeVisible({ timeout: 15_000 });
  await inspector.getByRole("tab", { name: "Actions", exact: true }).click();
  await inspector.getByRole("combobox", { name: "Choose an action" }).selectOption({ label: "Find Familiar Effect" });
  const preview = inspector.getByRole("region", { name: "Action resolution preview" });
  await expect(preview).toContainText("Spellbook ritual · no slot");
  await expect(preview.getByRole("checkbox", { name: /Review familiar placement/ })).toBeChecked();
  await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
  const editor = panel(seat);
  await expect(editor).toContainText("Ritual without a spell slot");
  await editor.getByRole("combobox", { name: "Companion form", exact: true }).selectOption("owl");
  await editor.getByRole("combobox", { name: "Spirit type" }).selectOption("Celestial");
  await editor.getByRole("textbox", { name: "Companion name" }).fill("Clover");
  await expect(editor).toContainText("Tiny Celestial");
  await expect(editor).toContainText("Fly 60 ft.");
  await expect(editor).toContainText("Cannot attack");
}

test("a player requests an owl, the GM reviews placement and the caster controls the familiar", async ({ page, browser }, info) => {
  test.setTimeout(135_000);
  const name = "Companions " + crypto.randomUUID().slice(0, 6);
  const table = await temporaryChat(page, name);
  const player = await browser.newPage();
  try {
    await table.invitePlayer(player);
    const api = table.url + "/systems/dnd-5e-srd";
    const response = await page.request.post(api + "/characters", { headers: { "idempotency-key": crypto.randomUUID() }, data: {
      creationMode: "level-one-srd", templateId: "wizard", name: "The bookkeeper", ownerUserId: "usr_demo_player",
      backgroundId: "criminal", speciesId: "orc", abilityScoreIncreases: { intelligence: 2, dexterity: 1 },
      classSkillProficiencies: ["arcana", "history"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", weaponMasteryChoices: [],
      classCantripChoices: ["acid-splash", "message", "poison-spray"],
      wizardSpellbookChoices: ["alarm", "charm-person", "comprehend-languages", "detect-magic", "disguise-self", "find-familiar"],
      classPreparedSpellChoices: ["alarm", "charm-person", "detect-magic", "disguise-self"],
    } });
    await expect(response).toBeOK();
    const wizard = (await response.json()).actor as Actor;
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((row) => row.active)!;
    const token = await placeSceneToken(page.request, scene.id, {
      actorId: wizard.id, name: wizard.name, x: 250, y: 250, width: 50, height: 50, disposition: "friendly",
    });
    await Promise.all([page, player].map(async (seat) => {
      await seat.goto(table.live);
      await expectCurrentCampaign(seat, name);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    }));
    await selectInspectorPanel(page, "Chat");
    await reviewOwl(player, token.id);
    await expect(panel(player).getByRole("button", { name: "Confirm reviewed lifecycle" })).toHaveCount(0);
    await panel(player).getByRole("button", { name: "Draft request to GM" }).click();
    const chat = player.getByRole("textbox", { name: "Chat message", exact: true });
    await expect(chat).toHaveValue(/^\/gm .*Clover \(Celestial Owl\).*Ritual/);
    await expect(page.locator(".chat-body").filter({ hasText: "Clover" })).toHaveCount(0);
    const sent = player.waitForResponse((result) => result.request().method() === "POST" && tableRoute(tableApi + "/chat/messages")(result.url()));
    await chat.press("Enter");
    expect(await (await sent).json()).toMatchObject({ visibility: "gm_only" });
    await expect(page.locator(".chat-body").filter({ hasText: "Clover (Celestial Owl)" })).toBeVisible();
    await selectInspectorPanel(player, "Compendium");
    await expect(panel(player)).toContainText("No controlled-creature lifecycles yet");
    await reviewOwl(page, token.id);
    const editor = panel(page);
    // The owl starts beside its caster, and a square the GM picks instead stays picked.
    const across = editor.getByRole("spinbutton", { name: "Token X" });
    await expect(across).toHaveValue("300");
    await across.fill("500");
    await editor.getByRole("button", { name: /Set position beside The bookkeeper/ }).click();
    await expect(across).toHaveValue("300");
    await editor.getByRole("button", { name: "Preview lifecycle" }).click();
    await expect(editor.getByText("Ready to confirm", { exact: true })).toBeVisible();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("familiar-review.png") });
    const placed = page.waitForResponse((result) => result.request().method() === "POST" && tableRoute(api + "/controlled-creatures")(result.url()));
    await editor.getByRole("button", { name: "Confirm reviewed lifecycle" }).click();
    const { tokens } = await (await placed).json();
    expect(tokens).toEqual([expect.objectContaining({ ownerUserIds: [wizard.ownerUserId], name: "Clover", x: 300 })]);
    const owl = panel(player).getByRole("listitem").filter({ hasText: "Clover" });
    await expect(owl).toBeVisible({ timeout: 15_000 });
    expect((await (await player.request.get(tableApi + "/actors/" + wizard.id)).json()).data.spellSlots).toEqual(wizard.data.spellSlots);
    await owl.getByRole("button", { name: "Dismiss" }).click();
    await expect(owl).toContainText("dismissed");
    await expect(editor.getByRole("listitem").filter({ hasText: "Clover" })).toContainText("dismissed");
    await expect(page.locator('[data-token-id="' + tokens[0].id + '"]')).toHaveCount(0);
  } finally {
    await player.close();
    await table.remove();
  }
});
