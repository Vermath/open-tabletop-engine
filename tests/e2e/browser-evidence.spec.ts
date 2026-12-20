import { deleteTokenById, expectEmberTable } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { applyReviewedTypedDamageToHp } from "./reviewed-typed-damage.js";

const apiBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
const apiControlBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_CONTROL_PORT ?? Number(process.env.OTTE_E2E_API_PORT ?? 4100) + 1000}`;

type FirstSessionPath = {
  className: "Cleric" | "Rogue" | "Wizard";
  speciesName: "Dwarf" | "Elf" | "Halfling";
  characterName: string;
  encounterName: string;
  sessionTitle: string;
};

function statusMessage(page: Page, text: string | RegExp) {
  return page.getByRole("status").filter({ hasText: text }).first();
}

async function openDetails(details: Locator) {
  const summary = details.locator(":scope > summary");
  await expect(summary).toBeVisible();
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await summary.click();
  }
  await expect(details).toHaveJSProperty("open", true);
}

async function openInspectorPanel(page: Page, panelName: "Actors" | "Combat" | "Journal" | "Plugins" | "Sessions") {
  await selectInspectorPanel(page, panelName);
}

async function endActiveCombatIfPresent(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await openInspectorPanel(page, "Combat");
  const combatPanel = page.getByRole("tabpanel", { name: "Combat" });
  const endCombat = combatPanel.getByRole("button", { name: "End combat", exact: true });
  const empty = combatPanel.getByRole("heading", { name: "No Active Combat" });
  await expect(empty.or(endCombat)).toBeVisible({ timeout: 15_000 });
  if (await empty.isVisible()) return;
  await endCombat.click();
  await combatPanel.getByRole("button", { name: "Confirm end combat", exact: true }).click();
  await expect(combatPanel.getByRole("heading", { name: "No Active Combat" })).toBeVisible();
}

async function openEncounterBuilder(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox", { name: "Command palette search" }).fill("Open Encounter Builder");
  await palette.getByRole("option", { name: /Open Encounter Builder/ }).click();
  const dialog = page.getByRole("dialog", { name: "Encounter builder" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function clickAndReviewPreparedDndAction(locator: Locator): Promise<void> {
  const page = locator.page();
  await locator.click();
  const review = page.getByRole("dialog", { name: /Review .* action/ });
  await expect(review).toBeVisible();
  await expect(review.getByText("Structured consequence review", { exact: true })).toBeVisible();
  const commit = review.getByRole("button", { name: "Commit exact action", exact: true });
  await expect(commit).toBeEnabled();
  const commitResponse = page.waitForResponse((response) => {
    if (response.request().method() !== "POST" || !/\/actors\/[^/]+\/roll$/.test(new URL(response.url()).pathname)) return false;
    try {
      const body = response.request().postDataJSON() as { preparedPreviewKey?: string };
      return typeof body.preparedPreviewKey === "string";
    } catch {
      return false;
    }
  });
  await commit.click();
  const committed = await commitResponse;
  expect(committed.ok(), await committed.text()).toBeTruthy();
  await expect(review).toBeHidden();
}

async function openManageCategory(page: Page, categoryName: string) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(panel).toBeVisible();
  await panel.locator(".manage-category-button", { hasText: categoryName }).click();
  return panel;
}

async function closeManage(page: Page) {
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();
}

async function loginAsDemoGm(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);
}

function selectedActorPanel(page: Page) {
  return page.locator(".inspector");
}

function sdkRuntimePanel(page: Page) {
  return page.locator(".inspector .panel-stack", { hasText: "Runtime SDK" });
}

async function selectPartyActor(page: Page, actorName: string) {
  const partyRow = page.getByRole("region", { name: "Party" }).getByRole("button").filter({ hasText: actorName });
  await expect(partyRow).toBeVisible();
  await expect(async () => {
    await partyRow.click();
    await expect(partyRow).toHaveClass(/\bselected\b/, { timeout: 2_000 });
  }).toPass({ timeout: 10_000 });
  return partyRow;
}

async function openActorDisclosure(page: Page, summaryText: string) {
  const details = selectedActorPanel(page).locator("details.actor-detail-disclosure").filter({ hasText: summaryText }).first();
  await openDetails(details);
}

async function satisfyCountedCheckboxGroups(dialog: Locator) {
  const groups = dialog.locator("fieldset");
  for (let groupIndex = 0; groupIndex < await groups.count(); groupIndex += 1) {
    const group = groups.nth(groupIndex);
    const legend = (await group.locator("legend").textContent()) ?? "";
    const counts = legend.match(/\((\d+)\/(\d+)\)/);
    if (!counts) continue;
    let selected = Number(counts[1]);
    const required = Number(counts[2]);
    while (selected < required) {
      const choice = group.locator('input[type="checkbox"]:not(:checked):not(:disabled)').first();
      await expect(choice, `available choice for ${legend}`).toBeVisible();
      await choice.check();
      selected += 1;
    }
  }
}

async function createCharacterThroughWizard(page: Page, input: { className: string; speciesName: string; name: string }) {
  await page.getByRole("button", { name: "Open character creator" }).click();
  const dialog = page.getByRole("dialog", { name: "Character creator" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("radio").filter({ hasText: input.className }).click();
  await dialog.getByRole("button", { name: /Next/ }).click();

  await dialog.getByRole("radio").filter({ hasText: input.speciesName }).click();
  await satisfyCountedCheckboxGroups(dialog);
  const finishOrigin = dialog.getByRole("button", { name: /Next/ });
  await expect(finishOrigin, (await dialog.locator(".creator-validation").allTextContents()).join("\n")).toBeEnabled();
  await finishOrigin.click();

  await dialog.getByRole("radio").filter({ hasText: "Soldier" }).click();
  const backgroundTool = dialog.getByRole("combobox", { name: "Background tool proficiency" });
  if (await backgroundTool.isVisible().catch(() => false)) {
    const options = backgroundTool.locator("option");
    expect(await options.count()).toBeGreaterThan(1);
    await backgroundTool.selectOption({ index: 1 });
  }
  await satisfyCountedCheckboxGroups(dialog);
  const finishBackground = dialog.getByRole("button", { name: /Next/ });
  await expect(finishBackground, (await dialog.locator(".creator-validation").allTextContents()).join("\n")).toBeEnabled();
  await finishBackground.focus();
  await finishBackground.press("Enter");

  await dialog.getByRole("textbox", { name: "Character name" }).fill(input.name);
  await dialog.getByRole("button", { name: "Create character" }).click();
  await expect(dialog).toBeHidden();
  await expect(statusMessage(page, `${input.name} joined the party`)).toBeVisible();
  const partyRow = page.getByRole("region", { name: "Party" }).getByRole("button").filter({ hasText: input.name });
  await expect(partyRow).toBeVisible();
  await partyRow.click();
  return partyRow;
}

async function prepareEncounterParty(dialog: Locator, characterName: string) {
  const party = dialog.locator(".encounter-party");
  const clearParty = party.getByRole("button", { name: "Clear party" });
  if (await clearParty.isEnabled()) await clearParty.click();
  await expect(clearParty).toBeDisabled();

  const characterChoice = party.getByRole("checkbox", { name: characterName, exact: true });
  if (!(await characterChoice.isChecked())) await characterChoice.check();
  const characterRow = characterChoice.locator("xpath=ancestor::div[contains(@class, 'encounter-party-row')][1]");
  const placeOnScene = characterRow.getByRole("button", { name: "Place on scene" });
  if (await placeOnScene.isVisible()) await placeOnScene.click();
  await expect(characterRow).toContainText("On scene");
  await expect(party.locator(".encounter-party-readiness")).toContainText("All 1 selected character is on the scene.");
}

async function createSavedEncounterThroughBuilder(page: Page, input: { characterName: string; encounterName: string }) {
  const threatName = "Goblin Warrior";
  await page.reload();
  await expectEmberTable(page);
  await expect(page.getByRole("region", { name: "Party" })).toContainText(input.characterName);
  const dialog = await openEncounterBuilder(page);
  await dialog.getByRole("textbox", { name: "Encounter name" }).fill(input.encounterName);
  await dialog.getByRole("textbox", { name: "Search encounter threats" }).fill("Goblin");

  const threatLabel = dialog.getByText(threatName, { exact: true });
  await expect(threatLabel).toBeVisible({ timeout: 30_000 });
  const goblin = threatLabel.locator("xpath=ancestor::article[contains(@class, 'encounter-threat')][1]");
  await goblin.getByRole("button", { name: "Add" }).click();
  const livePlan = dialog.getByRole("region", { name: "Live encounter plan" });
  await expect(livePlan).toContainText(`${threatName} x1`);
  await expect(livePlan).toContainText("Party");
  await prepareEncounterParty(dialog, input.characterName);
  const save = dialog.getByRole("button", { name: "Save encounter" });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(statusMessage(page, `${input.encounterName} saved`)).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Saved encounters" })).toContainText(input.encounterName);
  const launch = dialog.getByRole("button", { name: "Place & review combat" });
  await expect(launch).toBeEnabled();
  await launch.click();
  await expect(dialog).toBeHidden();
  await expect(statusMessage(page, "Prepared 2 combatants (1 party, 1 hostile); review initiative to start.")).toBeVisible();

  const setup = page.getByRole("dialog", { name: "Review Vault Entry" });
  await expect(setup).toBeVisible();
  await expect(setup.getByRole("list", { name: "Scene combatants" })).toContainText(threatName);
  await setup.getByRole("spinbutton", { name: `${input.characterName} initiative` }).fill("15");
  const startCombat = setup.getByRole("button", { name: /Start combat \(2\)/ });
  await expect(startCombat).toBeEnabled();
  const response = page.waitForResponse((result) => result.request().method() === "POST"
    && new URL(result.url()).pathname === "/api/v1/campaigns/camp_demo/combats/start");
  await startCombat.click();
  const started = await response;
  expect(started.ok()).toBe(true);
  const { combat } = await started.json() as {
    combat: { id: string; sceneId: string; updatedAt: string; combatants: { tokenId: string }[] };
  };
  try {
    await expect(setup).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
    const combatPanel = page.getByRole("tabpanel", { name: "Combat" });
    await expect(combatPanel.getByRole("heading", { name: "Round 1" })).toBeVisible({ timeout: 15_000 });
    await expect(combatPanel.getByRole("list", { name: "Initiative order" })).toContainText(input.characterName);
    await expect(combatPanel.getByRole("list", { name: "Initiative order" })).toContainText(threatName);
    await endActiveCombatIfPresent(page);
  } catch (error) {
    // A failed UI assertion can leave this test's fight blocking the next creator.
    // Use the exact receipt so a different or subsequently edited combat stays untouched.
    await page.request.delete(`${apiBaseUrl}/api/v1/combats/${combat.id}?expectedUpdatedAt=${encodeURIComponent(combat.updatedAt)}`, {
      headers: { authorization: "Bearer otte-cookie-session", origin: new URL(page.url()).origin, "idempotency-key": "cleanup-" + combat.id },
    }).catch(() => undefined);
    throw error;
  } finally {
    // This journey places a new hero and a new enemy. Remove only the two
    // pieces named in this combat receipt, even after a failed UI check.
    for (const { tokenId } of combat.combatants) await deleteTokenById(page, tokenId, combat.sceneId);
  }
}

async function runLinkedSessionThroughDesk(page: Page, input: { encounterName: string; sessionTitle: string }) {
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await openInspectorPanel(page, "Sessions");
  const desk = page.getByRole("region", { name: "Session Desk" });
  await expect(desk).toBeVisible();
  await desk.getByRole("button", { name: "Plan session" }).click();
  const form = desk.getByRole("form", { name: "Plan campaign session" });
  await form.getByRole("textbox", { name: "Session title" }).fill(input.sessionTitle);
  await form.getByRole("textbox", { name: "Session agenda" }).fill(`Meet the party, face ${input.encounterName}, and close the first session.`);
  await form.getByRole("textbox", { name: "Session notes" }).fill("Browser evidence: creator, encounter, and session state stayed inside public product controls.");
  const sceneChoice = form.getByRole("checkbox", { name: "Vault Entry", exact: true });
  if (!(await sceneChoice.isChecked())) await sceneChoice.check();
  await openDetails(form.locator("details").filter({ hasText: "Linked encounters" }));
  const encounterChoice = form.getByRole("checkbox", { name: input.encounterName });
  if (!(await encounterChoice.isChecked())) await encounterChoice.check();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(statusMessage(page, `${input.sessionTitle} planned`)).toBeVisible();

  const editor = desk.getByRole("form", { name: `Edit session ${input.sessionTitle}` });
  await editor.getByRole("combobox", { name: "Scene to activate when session starts" }).selectOption({ label: "Vault Entry" });
  await editor.getByRole("button", { name: "Start session" }).click();
  await expect(statusMessage(page, `${input.sessionTitle} is live`)).toBeVisible();
  await expect(desk.getByRole("listitem").filter({ hasText: input.sessionTitle })).toContainText("live");

  await Promise.all([
    (async () => {
      const dialog = await page.waitForEvent("dialog", { timeout: 10_000 });
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toBe(`Complete ${input.sessionTitle}? This closes the live session and cannot be undone.`);
      await dialog.accept();
    })(),
    editor.getByRole("button", { name: "Complete session" }).click(),
  ]);
  await expect(statusMessage(page, `${input.sessionTitle} completed`)).toBeVisible();
  await expect(desk.getByRole("listitem").filter({ hasText: input.sessionTitle })).toContainText("completed");
}

async function runFirstSessionPath(page: Page, path: FirstSessionPath) {
  await loginAsDemoGm(page);
  await endActiveCombatIfPresent(page);
  await createCharacterThroughWizard(page, { className: path.className, speciesName: path.speciesName, name: path.characterName });
  await createSavedEncounterThroughBuilder(page, { characterName: path.characterName, encounterName: path.encounterName });
  await runLinkedSessionThroughDesk(page, { encounterName: path.encounterName, sessionTitle: path.sessionTitle });
}

async function assertPersistedFighterState(page: Page, actorName: string, expectedHp: number) {
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await selectPartyActor(page, actorName);
  await openInspectorPanel(page, "Actors");
  const actorPanel = selectedActorPanel(page);
  await expect(actorPanel.getByRole("heading", { name: actorName, exact: true })).toBeVisible();
  await actorPanel.getByRole("tab", { name: "Stats" }).click();
  await expect(actorPanel.getByRole("region", { name: "Actor at a glance" })).toContainText("Second Wind 2/2");
  await expect(actorPanel.getByLabel("Actor sheet target HP")).toHaveValue(String(expectedHp));

  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await openInspectorPanel(page, "Plugins");
  await expect(sdkRuntimePanel(page).getByRole("combobox", { name: "Advancement option" })).toContainText("Level 3");
}

test.describe("browser acceptance evidence", () => {
  test.setTimeout(210_000);

  test("Dwarf Cleric completes creator to encounter to first session", async ({ page }, testInfo) => {
    const suffix = `r${testInfo.retry}`;
    await runFirstSessionPath(page, {
      className: "Cleric",
      speciesName: "Dwarf",
      characterName: `Evidence Dwarf Cleric ${suffix}`,
      encounterName: `Cleric Goblin Watch ${suffix}`,
      sessionTitle: `Cleric First Session ${suffix}`,
    });
  });

  test("Elf Wizard completes creator to encounter to first session", async ({ page }, testInfo) => {
    const suffix = `r${testInfo.retry}`;
    await runFirstSessionPath(page, {
      className: "Wizard",
      speciesName: "Elf",
      characterName: `Evidence Elf Wizard ${suffix}`,
      encounterName: `Wizard Goblin Watch ${suffix}`,
      sessionTitle: `Wizard First Session ${suffix}`,
    });
  });

  test("Halfling Rogue completes creator to encounter to first session", async ({ page }, testInfo) => {
    const suffix = `r${testInfo.retry}`;
    await runFirstSessionPath(page, {
      className: "Rogue",
      speciesName: "Halfling",
      characterName: `Evidence Halfling Rogue ${suffix}`,
      encounterName: `Rogue Goblin Watch ${suffix}`,
      sessionTitle: `Rogue First Session ${suffix}`,
    });
  });

  test("reviewed D&D core state survives API restart and archive round trip", async ({ page }, testInfo) => {
    test.setTimeout(360_000);
    const fighterName = `Evidence Orc Fighter r${testInfo.retry}`;

    await loginAsDemoGm(page);
    await endActiveCombatIfPresent(page);
    await createCharacterThroughWizard(page, { className: "Fighter", speciesName: "Orc", name: fighterName });

    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await openInspectorPanel(page, "Plugins");
    const sdkPanel = sdkRuntimePanel(page);
    const advancement = sdkPanel.getByRole("region", { name: "Actor advancement choices" });
    await expect(advancement.getByRole("combobox", { name: "Advancement option" })).toContainText("Level 2");
    await expect(sdkPanel.getByRole("button", { name: "Level Up", exact: true })).toBeDisabled();
    await advancement.getByRole("button", { name: "Save advancement draft" }).click();
    const savedAdvancement = sdkPanel.getByLabel("Saved advancement");
    await expect(savedAdvancement).toContainText("Saved advancement draft");

    await page.reload();
    await expectEmberTable(page);
    await selectPartyActor(page, fighterName);
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await openInspectorPanel(page, "Plugins");
    await expect(savedAdvancement).toContainText("Saved advancement draft");
    await savedAdvancement.getByRole("button", { name: "Cancel saved advancement" }).click();
    await expect(statusMessage(page, `${fighterName}'s saved advancement cancelled`)).toBeVisible();
    await expect(savedAdvancement).toBeHidden();

    await advancement.getByRole("radio", { name: /Fixed average/ }).check();
    await advancement.getByRole("button", { name: "Review advancement" }).click();
    await expect(advancement.getByRole("region", { name: "Advancement review step" })).toContainText("Level 2");
    await expect(savedAdvancement).toContainText("Saved advancement ready for review");

    await page.reload();
    await expectEmberTable(page);
    await selectPartyActor(page, fighterName);
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await openInspectorPanel(page, "Plugins");
    await expect(savedAdvancement).toContainText("Saved advancement ready for review");
    await savedAdvancement.getByRole("button", { name: "Resume saved advancement" }).click();
    await expect(advancement.getByRole("region", { name: "Advancement review step" })).toContainText("Level 2");
    await advancement.getByLabel("Confirm advancement review").check();
    await sdkPanel.getByRole("button", { name: "Level Up", exact: true }).click();
    await expect(statusMessage(page, `${fighterName} advanced to Level 2`)).toBeVisible();

    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectPartyActor(page, fighterName);
    await openInspectorPanel(page, "Actors");
    const actorPanel = selectedActorPanel(page);
    await expect(actorPanel.getByRole("heading", { name: fighterName, exact: true })).toBeVisible();
    await actorPanel.getByRole("tab", { name: "Stats" }).click();
    const healingTargetHp = actorPanel.getByLabel("Actor sheet target HP");
    await expect(healingTargetHp).toHaveAccessibleDescription("Higher HP heals immediately. Lower HP opens a damage review for the difference before defenses.");
    await applyReviewedTypedDamageToHp(page, { apiBaseUrl, campaignName: "The Ember Vault", actorName: fighterName, targetHp: 1 });
    await expect(healingTargetHp).toHaveValue("1");

    await actorPanel.getByRole("tab", { name: "Actions" }).click();
    await openActorDisclosure(page, "Actor details");
    await actorPanel.getByRole("combobox", { name: "Action target actor" }).selectOption({ label: fighterName });
    const applyActionEffect = actorPanel.getByRole("checkbox", { name: "Apply action effect" });
    if (!(await applyActionEffect.isChecked())) await applyActionEffect.check();
    const consumeActionResources = actorPanel.getByRole("checkbox", { name: "Consume action resources" });
    if (!(await consumeActionResources.isChecked())) await consumeActionResources.check();
    const secondWind = actorPanel.getByRole("region", { name: "Actor action sheet" }).locator("article", { hasText: "Second Wind" }).first();
    await expect(secondWind).toContainText("effect supported");
    const actionPreview = actorPanel.getByRole("region", { name: "Action resolution preview" });
    await secondWind.getByRole("button", { name: "Preview" }).click();
    await expect(actionPreview).toContainText("Preview ready");
    await clickAndReviewPreparedDndAction(actionPreview.getByRole("button", { name: "Continue to final review for previewed action" }));
    await expect(statusMessage(page, `${fighterName} used action: Second Wind 1; healing applied`)).toBeVisible();
    await expect(actorPanel.getByRole("region", { name: "Actor at a glance" })).toContainText("Second Wind 1/2");
    await actorPanel.getByRole("tab", { name: "Stats" }).click();
    await expect.poll(async () => Number(await healingTargetHp.inputValue())).toBeGreaterThan(1);
    const expectedHp = Number(await healingTargetHp.inputValue());

    await openDetails(actorPanel.locator("details.actor-rest-disclosure"));
    const recovery = actorPanel.locator("details.actor-rest-card").first();
    await openDetails(recovery);
    await recovery.getByRole("button", { name: "Review short rest" }).click();
    const restReview = recovery.locator('[aria-label="Exact short rest review"]');
    await expect(restReview).toBeVisible();
    await restReview.getByLabel("Confirm exact rest review").check();
    await restReview.getByRole("button", { name: "Apply short rest" }).click();
    await expect(restReview).toBeHidden();
    await expect(actorPanel.getByRole("region", { name: "Actor at a glance" })).toContainText("Second Wind 2/2");
    await expect(healingTargetHp).toHaveValue(String(expectedHp));

    const beforeRestartResponse = await page.request.get(`${apiControlBaseUrl}/status`);
    expect(beforeRestartResponse.ok(), await beforeRestartResponse.text()).toBeTruthy();
    const beforeRestart = await beforeRestartResponse.json() as { generation: number; running: boolean };
    expect(beforeRestart.running).toBe(true);
    const restartResponse = await page.request.post(`${apiControlBaseUrl}/restart`);
    expect(restartResponse.ok(), await restartResponse.text()).toBeTruthy();
    const restarted = await restartResponse.json() as { generation: number; restarted: boolean };
    expect(restarted).toEqual({ generation: beforeRestart.generation + 1, restarted: true });
    await expect.poll(
      async () => page.request.get(`${apiBaseUrl}/api/v1/health`).then((response) => response.ok()).catch(() => false),
      { timeout: 30_000 },
    ).toBe(true);
    await page.reload();
    await expectEmberTable(page);
    await assertPersistedFighterState(page, fighterName, expectedHp);

    const managePanel = await openManageCategory(page, "Archives");
    const exportWizard = managePanel.getByRole("region", { name: "Archive export wizard" });
    const downloadPromise = page.waitForEvent("download");
    await exportWizard.getByRole("button", { name: "Export JSON (small archives)" }).click();
    const download = await downloadPromise;
    const archiveDirectory = mkdtempSync(join(tmpdir(), "otte-browser-core-loop-"));
    const archivePath = join(archiveDirectory, download.suggestedFilename());
    await download.saveAs(archivePath);

    await closeManage(page);
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectPartyActor(page, fighterName);
    await openInspectorPanel(page, "Actors");
    await applyReviewedTypedDamageToHp(page, { apiBaseUrl, campaignName: "The Ember Vault", actorName: fighterName, targetHp: 0 });
    await expect(selectedActorPanel(page).getByLabel("Actor sheet target HP")).toHaveValue("0");
    await page.reload();
    await expectEmberTable(page);
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectPartyActor(page, fighterName);
    await openInspectorPanel(page, "Actors");
    await expect(selectedActorPanel(page).getByLabel("Actor sheet target HP")).toHaveValue("0");

    const importPanel = await openManageCategory(page, "Archives");
    const importWizard = importPanel.getByRole("region", { name: "Archive import wizard" });
    await expect(importWizard.getByRole("combobox", { name: "Archive import mode" })).toHaveValue("upsert");
    await importPanel.getByLabel("Import campaign archive").setInputFiles(archivePath);
    await page.getByRole("dialog", { name: "Review archive import" }).getByRole("button", { name: "Apply reviewed import" }).click();
    const importStatus = importPanel.locator("#import-status");
    await expect(importStatus).toContainText(download.suggestedFilename());
    await expect(importStatus).toContainText(/· 1 campaign, \d+ scenes?, \d+ tokens?, \d+ actors?, \d+ journals?/);
    await expect(importPanel.getByLabel("Archive import recovery")).toHaveCount(0);
    await closeManage(page);
    await page.reload();
    await expectEmberTable(page);
    await assertPersistedFighterState(page, fighterName, expectedHp);
  });
});
