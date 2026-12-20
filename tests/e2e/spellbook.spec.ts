import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
const system = tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd";
const starter = ["bless", "command", "cure-wounds", "healing-word"];
const book = (page: Page) => page.getByRole("dialog", { name: "Spellbook" });
const opener = (page: Page) => page.getByRole("region", { name: "Actor at a glance" }).getByRole("button", { name: /^Spellbook/ });
const actions = (page: Page) => page.getByRole("region", { name: "Actor action sheet" });
const preview = (page: Page) => actions(page).getByRole("region", { name: "Action resolution preview" });

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}
async function fits(area: Locator) {
  await expect(area).toBeVisible();
  expect(await area.evaluate((node) => [node, ...node.querySelectorAll(".book-index,.book-detail,fieldset")]
    .every((pane) => pane.scrollWidth <= pane.clientWidth + 1))).toBe(true);
}

async function withCleric(page: Page, request: APIRequestContext, scene: Scene, level: 1 | 3, run: (
  read: () => Promise<Actor>, route: string
) => Promise<void>) {
  const post = async (url: string, data: Record<string, unknown>) => {
    const response = await request.post(url, { headers: headers(), data });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const { actor }: { actor: Actor } = await post(system + "/characters", {
    creationMode: "level-one-srd", templateId: "cleric", name: "Tess Hedgerow", ownerUserId: "usr_demo_player",
    backgroundId: "acolyte", speciesId: "dwarf", abilityScoreIncreases: { wisdom: 2, intelligence: 1 },
    classSkillProficiencies: ["medicine", "persuasion"], originLanguageChoices: ["dwarvish", "elvish"], classLanguageChoices: [],
    classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a",
    classEquipmentChoices: { "holy-symbol": "holy-symbol-amulet" }, backgroundEquipmentChoices: { "holy-symbol": "holy-symbol-emblem" },
    weaponMasteryChoices: [], divineOrder: "protector", classCantripChoices: ["guidance", "sacred-flame", "spare-the-dying"],
    classPreparedSpellChoices: starter, backgroundMagicInitiateCantrips: ["light", "thaumaturgy"],
    backgroundMagicInitiateSpell: "sanctuary", backgroundMagicInitiateAbility: "wisdom",
  });
  const route = system + "/actors/" + actor.id;
  const url = tableApi + "/actors/" + actor.id;
  const read = async (): Promise<Actor> => {
    const response = await request.get(url, { headers: headers() });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  try {
    if (level === 3) {
      for (const step of [2, 3]) {
        const plan = await post(route + "/rules-preview", {
          operation: "advancement", optionId: "level-up", hitPointMode: "fixed", prepare: true,
          classPreparedSpellChoices: [...starter, "guiding-bolt", "spiritual-weapon"].slice(0, step + 3),
          ...(step === 3 ? { subclassId: "life-domain" } : {})
        });
        expect(plan.status, JSON.stringify(plan.blockers)).toBe("ready");
        await post(route + "/advance", {
          preparedPreviewKey: plan.preparation.preparedPreviewKey, expectedUpdatedAt: plan.preparation.actorUpdatedAt
        });
      }
    }
    const token = await placeSceneToken(request, scene.id, { actorId: actor.id, name: actor.name });
    const map = await openTable(page, scene.name, true);
    await selectInspectorPanel(page, "Actors");
    await map.locator('[data-token-id="' + token.id + '"]').click();
    await expect(page.locator(".inspector").getByRole("heading", { name: actor.name, exact: true })).toBeVisible();
    await expect(opener(page)).toBeEnabled();
    await run(read, route);
  } finally {
    const cleaned = await request.delete(url, { headers: headers(), params: { expectedUpdatedAt: (await read()).updatedAt } });
    expect(cleaned.ok(), await cleaned.text()).toBe(true);
  }
}

test("a player adds a Cleric ritual from the class list only after reviewing a legal preparation swap", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await withCleric(page, request, activeTestScene, 1, async (read, route) => {
    const before = await read();
    const editor = page.getByRole("region", { name: "D&D spell preparation" });
    const review = editor.getByRole("region", { name: "Spell preparation review" });
    const apply = review.getByRole("button", { name: "Apply prepared spells" });
    await opener(page).press("Enter");
    await expect(book(page).getByRole("heading", { name: /^Spellbook/ })).toBeFocused();
    await expect(book(page)).toContainText(/Cleric.*Wisdom.*Attack.*Save DC/);
    await book(page).getByRole("button", { name: /^Bless/ }).click();
    await expect(book(page)).toContainText("Concentration");
    await fits(book(page));
    await capture(page, info, "known-spells");
    await book(page).getByRole("button", { name: "Prepare spells" }).press("Enter");
    await expect(editor).toBeFocused();
    await expect(editor).toContainText("4 / 4 selected");
    await editor.getByText("Browse Cleric spells", { exact: true }).press("Enter");
    await editor.getByLabel("Search class spells").fill("detect magic");
    await editor.getByLabel("Add Detect Magic for Cleric").check();
    await expect(editor).toContainText("Uncheck 1 to fit the Cleric limit.");
    await editor.getByRole("button", { name: "Preview preparation" }).click();
    await expect(review).toContainText("can prepare 4");
    await expect(apply).toBeDisabled();
    await editor.getByRole("checkbox", { name: /^Command/ }).uncheck();
    await expect(review).toBeHidden();
    await editor.getByRole("button", { name: "Preview preparation" }).click();
    await expect(review).toContainText("Add and prepare Detect Magic · Cleric");
    await expect(review).toContainText("Unprepare Command");
    await expect(apply).toBeDisabled();
    expect((await read()).updatedAt).toEqual(before.updatedAt);
    await review.getByRole("checkbox", { name: /I reviewed the timing/ }).check();
    await capture(page, info, "prepared-choices");
    await apply.click();
    await expect(editor.getByRole("checkbox", { name: /^Detect Magic/ })).toBeChecked();
    await expect(editor.getByRole("checkbox", { name: /^Command/ })).not.toBeChecked();
    expect((await read()).data.spellSlots).toEqual(before.data.spellSlots);
    await opener(page).click();
    await book(page).getByLabel("Filter spells").selectOption("Rituals");
    await book(page).getByRole("button", { name: /^Detect Magic/ }).click();
    await book(page).getByLabel("Spell slot or feature").selectOption("ritual");
    await expect(book(page)).toContainText("adds 10 minutes");
    await book(page).getByRole("button", { name: "Preview in Actions" }).press("Enter");
    await expect(actions(page).getByRole("combobox", { name: "Choose an action" })).toBeFocused();
    await expect(preview(page)).toContainText("Prepared ritual · no slot");
    await preview(page).getByRole("button", { name: "Use previewed action now" }).click();
    const final = page.getByRole("dialog", { name: /^Review / });
    await expect(final).toContainText("10 extra minutes");
    await expect(final).not.toContainText("Ritual Adept");
    const committed = page.waitForResponse((response) => response.url().endsWith(route.slice(tableApi.length) + "/roll") &&
      response.request().method() === "POST" && Boolean(response.request().postDataJSON().preparedPreviewKey));
    await final.getByRole("button", { name: "Commit exact action" }).click();
    expect(await (await committed).json()).toMatchObject({ usage: { ritualCast: true, consumed: [] } });
    expect((await read()).data.spellSlots).toEqual(before.data.spellSlots);
  });
});

test("a phone spellbook keeps search and focus while browsing and previews a higher slot without spending it", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(110_000);
  await withCleric(page, request, activeTestScene, 3, async (read) => {
    const before = await read();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
    await opener(page).click();
    const search = book(page).getByLabel("Find a spell");
    await search.fill("healing");
    const healing = book(page).getByRole("button", { name: /^Healing Word/ });
    await expect(healing).toBeVisible();
    await fits(book(page));
    await capture(page, info, "phone-spells");
    await healing.press("Enter");
    await expect(book(page).getByRole("heading", { name: "Healing Word" })).toBeFocused();
    await expect(book(page).getByText("Abjuration", { exact: true })).toBeVisible();
    await expect(book(page).getByText("instantaneous", { exact: true })).toBeVisible();
    await book(page).getByRole("button", { name: "All spells" }).click();
    await expect(search).toHaveValue("healing");
    await expect(healing).toBeFocused();
    await healing.click();
    await book(page).getByLabel("Spell slot or feature").selectOption("2");
    await expect(book(page)).toContainText("+2d4 per slot level above 1");
    const open = book(page).getByRole("button", { name: "Preview in Actions" });
    await open.scrollIntoViewIfNeeded();
    await expect(open).toBeInViewport();
    await fits(book(page));
    await capture(page, info, "phone-upcast");
    await open.click();
    await expect(preview(page).getByLabel("Spell slot or feature")).toHaveValue("2");
    await expect(preview(page)).toContainText("Level 2 Spell Slot 1");
    await expect(preview(page)).toContainText("+2d4");
    expect((await read()).data.spellSlots).toEqual(before.data.spellSlots);
    await opener(page).press("Enter");
    await page.keyboard.press("Escape");
    await expect(opener(page)).toBeFocused();
    await opener(page).press("Enter");
    await book(page).getByRole("button", { name: "Prepare spells" }).click();
    const editor = page.getByRole("region", { name: "D&D spell preparation" });
    await editor.getByText("Browse Cleric spells").click();
    await editor.getByLabel("Search class spells").fill("detect");
    await editor.getByLabel("Add Detect Magic for Cleric").scrollIntoViewIfNeeded();
    await fits(editor);
    await capture(page, info, "phone-class-list");
  });
});
