import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page, type Request, type TestInfo } from "@playwright/test";
import type { Actor, Scene, Token } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

const auth = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
const system = tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd";
const panel = (page: Page) => page.locator(".inspector");
const review = (page: Page) => page.getByRole("dialog", { name: /^Review / });
const preview = (page: Page) => panel(page).getByRole("region", { name: "Action resolution preview" });
const choose = (page: Page) => panel(page).getByRole("combobox", { name: "Choose an action" });
const confirm = (page: Page) => preview(page).getByRole("button", { name: "Continue to final review for previewed action" });
const remaining = (actor: Actor, pool: "spellSlots" | "resources", key: string) =>
  (actor.data[pool] as Record<string, { current: number }>)[key]!.current;
async function photo(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function withCaster(page: Page, info: TestInfo, request: APIRequestContext, scene: Scene, templateId: "cleric" | "paladin" | "wizard",
  run: (read: () => Promise<Actor>, route: string) => Promise<void>) {
  const post = async (path: string, data: Record<string, unknown>) => {
    const response = await request.post(path, { headers: auth(), data });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const cleric = templateId === "cleric";
  const { actor }: { actor: Actor } = await post(system + "/characters", {
    templateId, name: cleric ? "Vela Fern" : templateId === "wizard" ? "Edda Starling" : "Hale Rivers", ownerUserId: "usr_demo_player",
    ...(cleric ? { speciesId: "gnome", gnomeLineage: "forest", speciesSpellcastingAbility: "wisdom" } : {}),
    ...(templateId === "wizard" ? {
      creationMode: "level-one-srd", backgroundId: "sage", speciesId: "elf",
      abilityScoreIncreases: { intelligence: 2, constitution: 1 }, classSkillProficiencies: ["insight", "investigation"],
      originLanguageChoices: ["common-sign-language", "dwarvish"], classLanguageChoices: [], elfLineage: "high-elf",
      elfCantrip: "prestidigitation", speciesSpellcastingAbility: "intelligence",
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a", weaponMasteryChoices: [],
      classCantripChoices: ["fire-bolt", "light", "mage-hand"],
      wizardSpellbookChoices: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"],
      classPreparedSpellChoices: ["burning-hands", "detect-magic", "magic-missile", "shield"],
      backgroundMagicInitiateCantrips: ["ray-of-frost", "shocking-grasp"],
      backgroundMagicInitiateSpell: "chromatic-orb", backgroundMagicInitiateAbility: "intelligence"
    } : {})
  });
  const url = tableApi + "/actors/" + actor.id;
  const route = system + "/actors/" + actor.id;
  const read = async (): Promise<Actor> => {
    const response = await request.get(url, { headers: auth() });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  try {
    if (cleric) {
      const spells = ["bless", "command", "cure-wounds", "healing-word", "guiding-bolt", "spiritual-weapon"];
      for (const level of [2, 3]) {
        const plan = await post(route + "/rules-preview", {
          operation: "advancement", optionId: "level-up", hitPointMode: "fixed", prepare: true,
          classPreparedSpellChoices: spells.slice(0, level + 3),
          ...(level === 3 ? { subclassId: "life-domain" } : {})
        });
        expect(plan.status, JSON.stringify(plan.blockers)).toBe("ready");
        await post(route + "/advance", {
          preparedPreviewKey: plan.preparation.preparedPreviewKey,
          expectedUpdatedAt: plan.preparation.actorUpdatedAt
        });
      }
    }
    const sceneUrl = tableApi + "/scenes/" + scene.id;
    const current = await request.get(sceneUrl, { headers: auth() });
    const token: Token = await post(sceneUrl + "/tokens", {
      actorId: actor.id, name: actor.name, x: 300, y: 250, width: 50, height: 50, expectedUpdatedAt: (await current.json()).updatedAt
    });
    const map = await openTable(page, scene.name, true);
    const hiddenRolls: string[] = [];
    const countRoll = (request: Request) => {
      if (request.method() === "POST" && request.url().endsWith(route.slice(tableApi.length) + "/roll")) hiddenRolls.push(request.postDataJSON().rollId);
    };
    page.on("request", countRoll);
    await selectInspectorPanel(page, "Actors");
    await map.locator('[data-token-id="' + token.id + '"]').click();
    await expect(panel(page).getByRole("heading", { name: actor.name, exact: true })).toBeVisible();
    await expect(panel(page).getByRole("group", { name: "Core statistics and rolls" })).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).locator('[aria-label="Action target actor"]')).toHaveCount(0);
    page.off("request", countRoll);
    expect(hiddenRolls, "Stats must not preview actions behind a closed disclosure").toEqual([]);
    if (cleric) {
      const header = panel(page).locator(".actor-identity");
      await expect(header).toContainText("Level 3");
      await expect(header).toContainText("Cleric");
      await expect(header.locator(".actor-portrait")).toBeVisible();
      const stats = panel(page).getByRole("group", { name: "Core statistics and rolls" });
      await expect(stats.getByRole("button", { name: /Roll Wisdom saving throw.*Advantage from Gnomish Cunning/ })).toContainText(/Save · Advantage\s*2d20kh1\+\d/);
      await expect(stats.getByRole("button", { name: /Roll Strength saving throw/ })).toContainText(/Save[+-]\d/);
      await expect(stats.getByRole("button", { name: /Roll Wisdom check/ })).toContainText(/Check[+-]\d/);
      await photo(page, info, "caster-stats");
      await header.getByRole("button", { name: "Sheet", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: actor.name });
      await expect(sheet.getByRole("meter", { name: "Hit points" })).toBeVisible();
      expect(await sheet.locator(".actor-sheet-body").evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await photo(page, info, "caster-popout");
      await sheet.getByRole("button", { name: "Close full character sheet" }).click();
      await expect(sheet).toBeHidden();
    }
    await panel(page).getByRole("tab", { name: "Actions", exact: true }).click();
    await run(read, route);
  } finally {
    const removed = await request.delete(url, { headers: auth(), params: { expectedUpdatedAt: (await read()).updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
}

test("a player upcasts from the action sheet, can cancel without spending, then uses a species cast without another slot", async ({ page, activeTestScene, request }, info) => {
  test.setTimeout(150_000);
  await withCaster(page, info, request, activeTestScene, "cleric", async (read, route) => {
    const before = await read();
    const base = remaining(before, "spellSlots", "level1");
    const second = remaining(before, "spellSlots", "level2");
    const species = remaining(before, "resources", "gnomeSpeakWithAnimals");
    expect(second).toBeGreaterThan(0);
    const preparations: Array<Record<string, unknown>> = [];
    const commits: Array<Record<string, unknown>> = [];
    page.on("request", (r) => {
      if (r.method() !== "POST" || !r.url().endsWith(route.slice(tableApi.length) + "/roll")) return;
      const body = r.postDataJSON();
      if (body.prepare) preparations.push(body);
      if (body.preparedPreviewKey) commits.push(body);
    });
    await choose(page).selectOption({ label: "Healing Word Healing" });
    await expect(preview(page).getByLabel("Action target actor")).toHaveValue(before.id);
    const cost = preview(page).getByLabel("Spell slot or feature");
    await expect(cost).toHaveValue("1");
    await cost.selectOption("2");
    await expect(preview(page)).toContainText("Level 2 Spell Slot 1");
    await expect(preview(page)).toContainText("spends the listed resources without changing HP");
    // 2d4 base, Wisdom, one level of upcasting and Disciple of Life.
    await expect(preview(page)).toContainText("2d4+3+2d4+4");
    await cost.scrollIntoViewIfNeeded();
    await photo(page, info, "upcast");
    await confirm(page).click();
    await expect(review(page)).toContainText("Level 2 Spell Slot");
    await expect(review(page)).toContainText("spends the listed resources without changing HP");
    await expect(review(page)).toContainText("2d4+3+2d4+4");
    await expect(review(page).getByRole("heading", { level: 2 })).toBeFocused();
    await photo(page, info, "upcast-review");
    await page.keyboard.press("Tab");
    await expect(review(page).getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(review(page)).toBeHidden();
    expect(remaining(await read(), "spellSlots", "level2")).toBe(second);
    expect(commits).toHaveLength(0);
    await confirm(page).click();
    await review(page).getByRole("button", { name: "Commit exact action" }).click();
    await expect.poll(async () => remaining(await read(), "spellSlots", "level2")).toBe(second - 1);
    expect(remaining(await read(), "spellSlots", "level1")).toBe(base);
    expect(preparations).toMatchObject([{ spellSlotLevel: 2 }, { spellSlotLevel: 2 }]);
    expect(commits).toHaveLength(1);
    expect(commits[0]).not.toHaveProperty("spellSlotLevel");

    await choose(page).selectOption({ label: "Speak with Animals Effect" });
    await expect(cost).toHaveValue("1");
    await cost.selectOption("feature");
    await expect(preview(page)).toContainText("Gnome Speak with Animals 1");
    await confirm(page).click();
    await expect(review(page)).toContainText("Gnome Speak with Animals");
    await review(page).getByRole("button", { name: "Commit exact action" }).click();
    await expect.poll(async () => remaining(await read(), "resources", "gnomeSpeakWithAnimals")).toBe(species - 1);
    expect(remaining(await read(), "spellSlots", "level1")).toBe(base);
    expect(remaining(await read(), "spellSlots", "level2")).toBe(second - 1);
    expect(preparations[2]).toMatchObject({ useFreeResource: true });
    expect(preparations[2]).not.toHaveProperty("spellSlotLevel");
  });
});

test("a wizard can review an unprepared spellbook ritual and distinguish it from a prepared cast", async ({ page, activeTestScene, request }, info) => {
  test.setTimeout(120_000);
  await withCaster(page, info, request, activeTestScene, "wizard", async (read, route) => {
    const initial = await read();
    const slots = remaining(initial, "spellSlots", "level1");
    await choose(page).selectOption({ label: "Detect Magic Effect" });
    const resource = preview(page).getByLabel("Spell slot or feature");
    await expect(resource).toHaveValue("1");
    await expect(resource.locator('option[value="feature"]')).toHaveCount(0);
    await resource.selectOption("ritual");
    await expect(preview(page)).toContainText("Ritual casting takes 10 extra minutes");
    await choose(page).selectOption({ label: "Alarm Effect" });
    await expect(resource).toHaveCount(0);
    await expect(preview(page)).toContainText("Spellbook ritual · no slot");
    await preview(page).getByRole("button", { name: "Use previewed action now" }).click();
    await expect(review(page)).toContainText("Ritual Adept");
    await expect(review(page)).toContainText("10 extra minutes");
    await expect(review(page)).toContainText("No dice required");
    await expect(review(page).getByText(/Alarm Effect has SRD metadata/)).toHaveCount(1);
    await photo(page, info, "spellbook-ritual");
    const committed = page.waitForResponse((response) => response.request().method() === "POST" &&
      response.url().endsWith(route.slice(tableApi.length) + "/roll") && Boolean(response.request().postDataJSON().preparedPreviewKey));
    await review(page).getByRole("button", { name: "Commit exact action" }).click();
    const result = await committed;
    expect(result.ok(), await result.text()).toBe(true);
    expect(await result.json()).toMatchObject({ usage: { ritualCast: true, consumed: [] } });
    expect(remaining(await read(), "spellSlots", "level1")).toBe(slots);
    await choose(page).selectOption({ label: "Detect Magic Effect" });
    await expect(resource).toHaveValue("1");
  });
});

test("the phone sheet bounds Lay on Hands, spends the chosen amount and explains an automatic save failure", async ({ page, activeTestScene, request }, info) => {
  test.setTimeout(120_000);
  await withCaster(page, info, request, activeTestScene, "paladin", async (read, route) => {
    await choose(page).selectOption({ label: "Lay On Hands" });
    const input = preview(page).getByLabel("Lay on Hands points");
    const initial = await read();
    const points = remaining(initial, "resources", "layOnHands");
    await input.fill(String(points + 1));
    await expect(preview(page)).toContainText("Choose a whole number");
    await expect(confirm(page)).toBeDisabled();
    await input.fill("3");
    await expect(preview(page)).toContainText("Lay On Hands 3");
    await expect(preview(page)).toContainText("Apply to target is off");
    await page.setViewportSize({ width: 390, height: 740 });
    await input.scrollIntoViewIfNeeded();
    await expect(input).toBeInViewport();
    expect(await preview(page).evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await photo(page, info, "healing-points-phone");
    await confirm(page).click();
    await expect(review(page)).toContainText("Spend 3");
    await expect(review(page).locator("#consequence-review-summary")).toContainText(`Spend 3 (${points - 3} left)`);
    await expect(review(page)).toContainText("spends the listed resources without changing HP");
    await expect(review(page).getByRole("status")).toContainText("Nothing has been committed yet.");
    await expect(page.locator(".toast").filter({ hasText: "final exact-action review" })).toHaveCount(0);
    await expect(review(page).getByRole("button", { name: "Commit exact action" })).toBeInViewport();
    expect(await review(page).locator(".consequence-review-content").evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await photo(page, info, "healing-review-phone");
    await review(page).getByRole("button", { name: "Commit exact action" }).click();
    await expect.poll(async () => remaining(await read(), "resources", "layOnHands")).toBe(points - 3);
    const rail = page.locator(".rail-play");
    const undo = rail.getByRole("button", { name: "Undo last D&D rules change" });
    await expect(undo).toBeHidden();
    expect(await rail.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await rail.getByRole("button", { name: "Tools", exact: true }).click();
    await expect(undo).toBeInViewport();
    await undo.click();
    await expect.poll(async () => remaining(await read(), "resources", "layOnHands")).toBe(points);
    await expect(preview(page)).toContainText(points + "/" + points + " now", { timeout: 15_000 });

    const current = await read();
    const changed = await request.post(route + "/conditions", { headers: auth(), data: { conditionId: "paralyzed", expectedUpdatedAt: current.updatedAt } });
    expect(changed.ok(), await changed.text()).toBe(true);
    await panel(page).getByRole("tab", { name: "Stats", exact: true }).click();
    const save = panel(page).getByRole("button", { name: /Post Dexterity saving throw .*Automatic failure.*paralyzed/i });
    await expect(save).toContainText("Auto-fail", { timeout: 15_000 });
    await save.scrollIntoViewIfNeeded();
    await photo(page, info, "save-failure-phone");
    const receipt = page.waitForResponse((r) => {
      if (r.request().method() !== "POST" || !r.url().endsWith(route.slice(tableApi.length) + "/roll")) return false;
      const body = r.request().postDataJSON();
      return body.rollId === "save-dexterity" && (!r.ok() || body.commit !== false);
    });
    await save.click();
    const result = await receipt;
    expect(result.ok(), await result.text()).toBe(true);
    expect(result.request().postDataJSON().expectedUpdatedAt).toBe((await changed.json()).actor.updatedAt);
    expect(await result.json()).toMatchObject({ quickRoll: { metadata: { automaticFailure: true } }, roll: { total: 0 } });
  });
});

test.describe("Action targets on the map", () => {
  test.use({ hasTouch: true });
  test("a player can pick a spell target without switching actors, marking or moving a token", async ({ page, activeTestScene, request }, info) => {
    test.setTimeout(120_000);
    const ally = await placeSceneToken(request, activeTestScene.id, {
      name: "River scout", actorId: "act_valen", ownerUserIds: ["usr_demo_player"], x: 400,
    });
    await withCaster(page, info, request, activeTestScene, "cleric", async (read, route) => {
      const caster = await read();
      const map = page.locator(".scene-board");
      const source = map.locator(".token.primary-selected");
      const pick = preview(page).getByRole("button", { name: "Pick on map" });
      const target = preview(page).getByLabel("Action target actor");
      const cancel = page.getByRole("group", { name: "Pick an action target" }).getByRole("button", { name: "Cancel" });
      const scout = map.getByRole("button", { name: "Target River scout" });
      const cost = preview(page).getByLabel("Spell slot or feature");
      const writes: string[] = [];
      page.on("request", (r) => {
        if (r.method() !== "GET" && r.method() !== "OPTIONS" && r.url().includes("/tokens")) writes.push(r.url());
      });
      await choose(page).selectOption({ label: "Healing Word Healing" });
      await cost.selectOption("2");
      await expect(target).toHaveValue(caster.id);
      await pick.click();
      await expect(cancel).toBeFocused();
      await map.click({ position: { x: 210, y: 190 } });
      await expect(source).toHaveAttribute("aria-label", "Target " + caster.name);
      await scout.press("ArrowRight");
      const changed = page.waitForResponse((r) => r.request().method() === "POST" &&
        r.url().endsWith(route.slice(tableApi.length) + "/roll") && r.request().postDataJSON().targetActorId === ally.actorId);
      await scout.click();
      const response = await changed;
      expect(response.ok(), await response.text()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({ commit: false, spellSlotLevel: 2 });
      await expect(target).toHaveValue(ally.actorId!);
      await expect(source).toHaveAttribute("aria-label", new RegExp(caster.name));
      await expect(pick).toBeFocused();

      await pick.press("Enter");
      await page.keyboard.press("Escape");
      await expect(target).toHaveValue(ally.actorId!);
      await pick.click();
      await cancel.click();
      await expect(target).toHaveValue(ally.actorId!);
      await pick.click();
      await map.getByRole("button", { name: "Target " + caster.name }).press("Enter");
      await expect(target).toHaveValue(caster.id);

      await page.setViewportSize({ width: 390, height: 740 });
      await pick.tap();
      await expect(panel(page)).toBeHidden();
      await scout.tap();
      await expect(target).toHaveValue(ally.actorId!);
      await expect(cost).toHaveValue("2");
      expect((await read()).updatedAt).toBe(caster.updatedAt);
      expect(writes).toEqual([]);

      // A normal click must immediately select the other character again.
      await page.setViewportSize({ width: 1600, height: 1000 });
      await map.locator('[data-token-id="' + ally.id + '"]').click();
      await expect(source).toHaveAttribute("data-token-id", ally.id);
    });
  });
});
