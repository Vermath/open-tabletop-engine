import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Actor, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { tableApi } from "./table-seats.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const auth = (user = gm) => ({ "x-user-id": user, "idempotency-key": randomUUID() });
const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true });
const hp = (actor: Actor) => (actor.data.hp as { current: number }).current;
const inspector = (page: Page) => page.locator(".inspector");

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function roster(request: APIRequestContext, sceneId: string, run: (setup: {
  create(name: string, ownerUserId?: string, templateId?: string): Promise<Actor>;
  place(x: number, name: string, actor?: Actor): Promise<Token>;
  mark(token: Token, userId: string, targeted?: boolean): Promise<Token>;
  read(actor: Actor): Promise<Actor>;
}) => Promise<void>) {
  const created: Actor[] = [];
  async function read(actor: Actor): Promise<Actor> {
    const response = await request.get(tableApi + "/actors/" + actor.id, { headers: auth() });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  try {
    await run({
      read,
      async create(name, ownerUserId = gm, templateId = "fighter") {
        const response = await request.post(tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd/characters", {
          headers: auth(), data: { templateId, name, ownerUserId }
        });
        expect(response.ok(), await response.text()).toBe(true);
        const { actor } = await response.json();
        created.push(actor);
        return actor;
      },
      async place(x, name, actor) {
        const base = tableApi + "/scenes/" + sceneId;
        const current = await request.get(base, { headers: auth() });
        const response = await request.post(base + "/tokens", {
          headers: auth(), data: { name, actorId: actor?.id, x, y: 250, width: 50, height: 50, expectedUpdatedAt: (await current.json()).updatedAt }
        });
        expect(response.ok(), await response.text()).toBe(true);
        return response.json();
      },
      async mark(token, userId, targeted = true) {
        const response = await request.post(tableApi + "/tokens/" + token.id + "/target", {
          headers: auth(userId), data: { targeted, expectedUpdatedAt: token.updatedAt }
        });
        expect(response.ok(), await response.text()).toBe(true);
        return response.json();
      }
    });
  } finally {
    for (const actor of created) {
      const current = await read(actor);
      const removed = await request.delete(tableApi + "/actors/" + actor.id, { headers: auth(), params: { expectedUpdatedAt: current.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
}

async function openDamage(page: Page, sceneName: string, token: Token, asPlayer = false) {
  const board = await openTable(page, sceneName, asPlayer);
  await selectInspectorPanel(page, "Actors");
  await board.locator('[data-token-id="' + token.id + '"]').click();
  await expect(inspector(page).getByRole("heading", { name: token.name, exact: true })).toBeVisible();
  const sheet = inspector(page).getByRole("region", { name: "Reviewed typed damage", exact: true });
  await button(inspector(page), "Open reviewed typed damage").click();
  await expect(sheet).toBeFocused();
  await expect(sheet.getByLabel("Typed damage amount")).toBeVisible();
  return sheet;
}

test("one HP click leads to a mixed hit on marked sheets, a readable review and one group undo", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await roster(request, activeTestScene.id, async ({ create, place, mark, read }) => {
    const source = await create("Spellcaster");
    const first = await create("Red warden", player);
    const second = await create("Blue warden");
    const token = await place(100, source.name, source);
    await mark(await place(250, first.name, first), gm);
    await mark(await place(350, first.name, first), gm);
    await mark(await place(450, second.name, second), gm);
    await mark(await place(550, "Map only"), gm);
    const sheet = await openDamage(page, activeTestScene.name, token);
    await button(sheet, "Use my marks · 2").click();
    const recipients = sheet.getByRole("group", { name: "Damage recipients" });
    await expect(recipients.locator(".damage-recipient")).toHaveCount(2);
    await expect(recipients.locator(".damage-recipient").filter({ hasText: source.name })).toHaveCount(0);
    await expect(recipients).toContainText("Multiple marks on the same sheet count once");
    await expect(recipients).toContainText("1 marked token has no editable D&D sheet");
    await sheet.getByLabel("Typed damage input").selectOption("components");
    await sheet.getByLabel("Mixed damage component 1 amount").fill("3");
    await sheet.getByLabel("Mixed damage component 2 amount").fill("2");
    await capture(page, info, "mixed-hit-input");

    const preparing = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/rules-preview"));
    await sheet.getByLabel("Mixed damage component 2 amount").press("Enter");
    const prepared = await preparing;
    expect(prepared.ok(), await prepared.text()).toBe(true);
    const input = prepared.request().postDataJSON();
    expect(input.components).toEqual([{ amount: 3, damageType: "slashing" }, { amount: 2, damageType: "fire" }]);
    expect(input.damageType).toBeUndefined();
    expect(input.targetActorIds).toHaveLength(1);
    expect(prepared.url()).not.toContain("/" + source.id + "/");
    const results = sheet.getByRole("group", { name: "Exact typed damage review" });
    await expect(results.getByRole("article")).toHaveCount(2);
    await expect(results).toContainText("HP " + hp(first) + " → " + (hp(first) - 5));
    await expect(results).toContainText("After defenses");
    expect(hp(await read(first))).toBe(hp(first));
    const apply = button(sheet, "Apply typed damage");
    await expect(apply).toBeDisabled();
    await sheet.getByLabel("Confirm exact typed damage review").check();
    await capture(page, info, "mixed-hit-review");
    const applied = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/typed-damage/apply"));
    await apply.click();
    const response = await applied;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toEqual(expect.objectContaining({ preparedPreviewKey: (await prepared.json()).preparation.preparedPreviewKey }));
    expect(hp(await read(source))).toBe(hp(source));
    expect(hp(await read(first))).toBe(hp(first) - 5);
    expect(hp(await read(second))).toBe(hp(second) - 5);
    await button(page.locator(".toast").filter({ hasText: "Damage applied to 2 characters" }), "Undo").click();
    await expect.poll(async () => hp(await read(first))).toBe(hp(first));
    expect(hp(await read(second))).toBe(hp(second));
  });
});

async function sustainDancingLights(request: APIRequestContext, wizard: Actor) {
  const base = tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + wizard.id;
  const post = async (suffix: string, data: object) => {
    const response = await request.post(base + suffix, { headers: auth(), data });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const learned = await post("/compendium", { entryId: "dancing-lights", expectedUpdatedAt: wizard.updatedAt });
  const cast = await post("/roll", {
    rollId: "spell-" + learned.item.id + "-effect", expectedUpdatedAt: learned.actor.updatedAt,
    consumeResources: true, prepare: true, commit: false
  });
  await post("/roll", { expectedUpdatedAt: learned.actor.updatedAt, preparedPreviewKey: cast.preparation.preparedPreviewKey });
}

test("a concentrating caster records a success, reviews a failure separately and keeps the original damage roll", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await roster(request, activeTestScene.id, async ({ create, place, read }) => {
    const wizard = await create("Aria", gm, "wizard");
    await sustainDancingLights(request, wizard);
    const token = await place(250, wizard.name, wizard);
    const sheet = await openDamage(page, activeTestScene.name, token);
    const glance = inspector(page).getByRole("region", { name: "Actor at a glance" });
    const modal = page.getByRole("dialog", { name: "End concentration for Aria?" });
    const trigger = button(glance, "Review ending concentration");
    // This review opens after a host read. Check the very first committed render.
    const firstFocus = await page.evaluateHandle(() => {
      let focused = false;
      const observer = new MutationObserver(() => {
        const title = document.getElementById("consequence-review-title");
        if (!title) return;
        observer.disconnect();
        focused = document.activeElement === title;
      });
      observer.observe(document.body, { subtree: true, childList: true });
      return () => focused;
    });
    await trigger.focus();
    await trigger.press("Enter");
    await expect(modal).toContainText("Dancing Lights Effect");
    expect(await firstFocus.evaluate((read) => read())).toBe(true);
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await expect(trigger).toBeFocused();
    await sheet.getByLabel("Typed damage input").selectOption("components");
    await button(sheet, "Review typed damage").click();
    await expect(sheet).toContainText("DC 10 Constitution save");
    await expect(button(sheet, "Apply typed damage")).toHaveCount(0);
    await button(sheet, "Record success").scrollIntoViewIfNeeded();
    await capture(page, info, "concentration-check");
    await button(sheet, "Record success").click();
    await expect(sheet).toContainText("Concentration kept");
    expect(hp(await read(wizard))).toBe(hp(wizard));
    await sheet.getByLabel("Confirm exact typed damage review").check();
    await button(sheet, "Apply typed damage").click();
    await expect.poll(async () => hp(await read(wizard))).toBe(hp(wizard) - 2);
    await expect(glance).toContainText("Concentrating: Dancing Lights Effect");
    await sheet.getByLabel("Typed damage input").selectOption("formula");
    await sheet.getByLabel("Typed damage formula").fill("1d4");
    const nextPreview = () => page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/rules-preview"));
    const pending = nextPreview();
    await button(sheet, "Review typed damage").click();
    const rolled = (await (await pending).json()).batch.targets[0].preview.details.amount;
    await expect(sheet).toContainText("1d4 = " + rolled);
    await button(sheet, "Review failed save").click();
    await expect(modal).toContainText("Failed DC 10 Constitution save after " + rolled + " damage");
    await expect(modal).toContainText("Damage still needs your separate review");
    await capture(page, info, "concentration-end");
    await button(modal, "Cancel").click();
    await expect(glance).toContainText("Dancing Lights Effect");
    await button(sheet, "Review failed save").click();
    const renewed = nextPreview();
    await button(modal, "End concentration").click();
    const input = (await renewed).request().postDataJSON();
    expect(input.amount).toBe(rolled);
    expect(input.formula).toBeUndefined();
    await expect(sheet).toContainText("1d4 = " + rolled);
    await expect(sheet).toContainText("Concentration already ended for Aria");
    await expect(glance).not.toContainText("Dancing Lights Effect");
    expect(hp(await read(wizard))).toBe(hp(wizard) - 2);
    await expect(button(sheet, "Apply typed damage")).toBeDisabled();
    await sheet.getByLabel("Confirm exact typed damage review").check();
    await button(sheet, "Apply typed damage").click();
    await expect.poll(async () => hp(await read(wizard))).toBe(hp(wizard) - 2 - rolled);
  });
});

test("a template keeps one save for a shared sheet, records concentration and cancels if a figure moves", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await roster(request, activeTestScene.id, async ({ create, place, read }) => {
    const wizard = await create("Luna", gm, "wizard");
    await sustainDancingLights(request, wizard);
    const token = await place(350, wizard.name, wizard);
    await place(450, "Luna echo", wizard);
    const map = await openTable(page, activeTestScene.name);
    const tools = page.getByRole("region", { name: "Annotation layers and history" });
    const areaTool = page.getByRole("button", { name: "Area template", exact: true });
    await areaTool.click();
    await button(tools, "Burst").click();
    await tools.getByLabel("Template save ability").selectOption("intelligence");
    await tools.getByLabel("Template damage formula").fill("2");
    await button(tools, "Close annotation settings").click();
    await map.press("Enter");
    await expect(map.locator(".keyboard-preview [data-template-token]")).toHaveCount(2);
    await map.press("Enter");
    await expect(map.locator(".annotation-layer:not(.draft) .scene-annotation.template")).toHaveCount(1);
    await areaTool.click();
    const review = tools.getByRole("region", { name: "Area template automation" });
    await expect(review).toContainText("2 of 2 selected");
    const rolls: Array<{ visibility: string; label: string }> = [];
    const saves: Array<{ visibility: string; rollId: string; expectedUpdatedAt: string }> = [];
    const actorRoll = "/actors/" + wizard.id + "/roll";
    const previews: Array<{ amount: number; targetDamages: Array<{ actorId: string; amount: number }> }> = [];
    const commits: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "POST") return;
      if (r.url().endsWith("/dice/roll")) rolls.push(r.postDataJSON());
      if (r.url().endsWith(actorRoll)) saves.push(r.postDataJSON());
      if (r.url().endsWith("/rules-preview")) previews.push(r.postDataJSON());
      if (r.url().endsWith("/typed-damage/apply")) commits.push(r.url());
    });
    const revision = (await read(wizard)).updatedAt;
    const response = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(actorRoll));
    await button(review, "Resolve saves").click();
    const receipt = await (await response).json();
    expect(receipt.roll).toMatchObject({ actorId: wizard.id, visibility: "gm_only", formula: "1d20+5" });
    expect(receipt.chat).toMatchObject({ rollId: receipt.roll.id, visibility: "gm_only" });
    expect(receipt.rulesMutationId).toBeUndefined();
    const outcome = (receipt.roll.total >= 14 ? "Saved " : "Failed ") + "Intelligence " + receipt.roll.total + " vs DC 14 · 1d20+5";
    const check = page.getByRole("dialog", { name: "Concentration for Luna" });
    await expect(check).toContainText("DC 10 Constitution save");
    await expect(check).toContainText(outcome);
    expect(rolls).toMatchObject([{ label: "Circle template save damage" }]);
    expect(saves).toMatchObject([{ rollId: "save-intelligence", visibility: "gm_only", expectedUpdatedAt: revision }]);
    await capture(page, info, "template-concentration");
    await button(check, "Record success").click();
    const final = page.getByRole("dialog", { name: "Intelligence save damage" });
    await expect(final).toContainText("Concentration kept");
    await expect(final).toContainText(outcome);
    expect(previews).toHaveLength(2);
    expect(previews[1]?.targetDamages).toEqual(previews[0]?.targetDamages);
    expect(previews[1]?.targetDamages).toHaveLength(1);
    const damage = previews[1]!.targetDamages[0]!.amount;
    expect(damage).toBe(receipt.roll.total >= 14 ? 1 : 2);
    await expect(final).toContainText("HP " + hp(wizard) + " → " + (hp(wizard) - damage));
    const exact = final.getByText("Luna /hp/current", { exact: true });
    await expect(exact).toBeHidden();
    await final.getByText(/Exact changes ·/).click();
    await expect(exact).toBeVisible();
    await final.getByText(/Exact changes ·/).click();
    expect(hp(await read(wizard))).toBe(hp(wizard));
    await capture(page, info, "template-receipt");
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 660 });
    await final.getByText(outcome, { exact: false }).scrollIntoViewIfNeeded();
    await expect(final.getByText(outcome, { exact: false })).toBeInViewport();
    expect(await final.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await capture(page, info, "template-receipt-phone");
    await button(final, "Apply damage to 1 character").click();
    if (desktop) await page.setViewportSize(desktop);
    await expect.poll(async () => hp(await read(wizard))).toBe(hp(wizard) - damage);
    expect(rolls).toHaveLength(1);
    expect(saves).toHaveLength(1);
    expect(commits).toHaveLength(1);

    await button(review, "Resolve saves").click();
    await expect(check).toBeVisible();
    const pieces = await request.get(tableApi + "/scenes/" + activeTestScene.id + "/tokens", { headers: auth() });
    const latest = (await pieces.json() as Token[]).find((entry) => entry.id === token.id)!;
    const moved = await request.patch(tableApi + "/tokens/" + token.id, {
      headers: auth(), data: { x: 50, y: 50, expectedUpdatedAt: latest.updatedAt }
    });
    expect(moved.ok(), await moved.text()).toBe(true);
    await expect(check).toBeHidden();
    await expect(button(review, "Refresh targets")).toBeVisible();
    expect(commits).toHaveLength(1);
    expect(hp(await read(wizard))).toBe(hp(wizard) - damage);
  });
});

test("a player rules half and skipped amounts, rechecks changed marks, and cannot add someone else's sheet", async ({ browser, baseURL, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL, hasTouch: true, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await roster(request, activeTestScene.id, async ({ create, place, mark, read }) => {
      const first = await create("Pearl", player);
      const saved = await create("Moon", player);
      const privateActor = await create("Private rival");
      const token = await place(200, first.name, first);
      await mark(token, player);
      const skipped = await mark(await place(400, saved.name, saved), player);
      await mark(await place(500, privateActor.name, privateActor), player);
      const sheet = await openDamage(page, activeTestScene.name, token, true);
      await page.setViewportSize({ width: 390, height: 844 });
      await button(sheet, "Use my marks · 2").tap();
      await sheet.getByText("Choose characters manually").tap();
      const choices = sheet.getByRole("group", { name: "Additional typed damage targets" });
      await expect(choices).not.toContainText(privateActor.name);
      await sheet.getByText("Choose characters manually").tap();
      await sheet.getByLabel("Typed damage amount").fill("7");
      await sheet.getByLabel("Damage for Pearl").selectOption("half");
      await sheet.getByLabel("Damage for Moon").selectOption("none");
      await capture(page, info, "damage-phone");
      await button(sheet, "Review typed damage").tap();
      await expect(sheet).toContainText("Half damage before defenses");
      await expect(sheet).toContainText("Skipped at zero · Moon");
      await mark(skipped, player, false);
      await expect(sheet).toContainText("review is out of date");
      await expect(button(sheet, "Apply typed damage")).toHaveCount(0);
      await button(sheet, "Edit damage").tap();
      await button(sheet, "Keep chosen names").tap();
      const preparing = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/rules-preview"));
      await button(sheet, "Review typed damage").tap();
      const prepared = await preparing;
      expect(prepared.ok(), await prepared.text()).toBe(true);
      expect(prepared.request().postDataJSON()).toMatchObject({ amount: 7, targetActorIds: [], targetDamages: [{ actorId: first.id, amount: 3 }] });
      await expect(sheet).toContainText("HP " + hp(first) + " → " + (hp(first) - 3));
      await sheet.getByLabel("Confirm exact typed damage review").check();
      await capture(page, info, "damage-phone-review");
      await button(sheet, "Apply typed damage").tap();
      await expect.poll(async () => hp(await read(first))).toBe(hp(first) - 3);
      expect((await read(saved)).updatedAt).toBe(saved.updatedAt);
      expect((await read(privateActor)).updatedAt).toBe(privateActor.updatedAt);
    });
  } finally {
    await context.close();
  }
});

test("lowering target HP keeps the difference for review and entering nothing leaves HP alone", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await roster(request, activeTestScene.id, async ({ create, place, read }) => {
    const actor = await create("Finch");
    const token = await place(350, actor.name, actor);
    const board = await openTable(page, activeTestScene.name);
    await selectInspectorPanel(page, "Actors");
    await board.locator('[data-token-id="' + token.id + '"]').click();
    const panel = inspector(page);
    await panel.getByRole("tab", { name: "Stats" }).click();
    const target = panel.getByLabel("Actor sheet target HP", { exact: true });
    const card = panel.getByRole("region", { name: "Reviewed typed damage" });
    const before = hp(actor);
    const intended = before - 7;
    const changes: string[] = [];
    page.on("request", (entry) => {
      if (entry.method() === "POST" && entry.url().endsWith("/roll") && entry.postDataJSON()?.commit === false) return;
      if (entry.method() !== "GET" && (entry.url().includes("/actors/" + actor.id) || entry.url().endsWith("/dice/roll"))) {
        changes.push(entry.url().split("/").at(-1)!);
      }
    });
    await expect(target).toHaveValue(String(before));
    await target.clear();
    await target.press("Enter");
    await expect(target).toHaveValue(String(before));
    await expect(card).toBeHidden();
    await target.fill(String(intended));
    await target.press("Enter");
    await expect(card).toBeFocused();
    await expect(target).toHaveValue(String(before));
    await expect(card.getByRole("note", { name: "Requested HP change" })).toContainText("HP " + before + " → " + intended);
    await expect(card.getByLabel("Typed damage amount")).toHaveValue("7");
    await expect(card.getByLabel("Typed damage type")).toHaveValue("");
    await expect(button(card, "Review typed damage")).toBeDisabled();
    await button(card, "Discard HP edit").click();
    await expect(card.getByRole("note")).toHaveCount(0);
    await target.fill(String(intended));
    await target.press("Enter");
    await expect(card.getByLabel("Typed damage amount")).toHaveValue("7");
    expect(changes).toEqual([]);
    await card.getByLabel("Typed damage type").selectOption("cold");
    await capture(page, info, "hp-difference");
    const preview = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/rules-preview"));
    await button(card, "Review typed damage").click();
    expect((await preview).request().postDataJSON()).toEqual({
      amount: 7, damageType: "cold", operation: "typed-damage", prepare: true, targetActorIds: []
    });
    await expect(card.getByRole("article")).toContainText("HP " + before + " → " + intended);
    expect(hp(await read(actor))).toBe(before);
    await expect(button(card, "Apply typed damage")).toBeDisabled();
    await card.getByLabel("Confirm exact typed damage review").check();
    await button(card, "Apply typed damage").click();
    await expect(target).toHaveValue(String(intended));
    expect(hp(await read(actor))).toBe(intended);
    expect(changes).toEqual(["rules-preview", "apply"]);
    await expect(card.getByRole("note")).toHaveCount(0);
  });
});

test("a public roll can become reviewed damage after replay verification, without rolling again or revealing private sheets", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await roster(request, activeTestScene.id, async ({ create, read }) => {
    const actor = await create("Amber", player);
    const other = await create("Hidden rival");
    const label = "Falling stone " + randomUUID().slice(0, 8);
    const response = await request.post(tableApi + "/dice/roll", {
      headers: auth(), data: { campaignId: "camp_demo", formula: "1d4+4", visibility: "public", label }
    });
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json();
    await openTable(page, activeTestScene.name, true);
    await selectInspectorPanel(page, "Chat");
    const summary = page.locator(".chat-roll-summary").filter({ hasText: label });
    await expect(summary).toBeEnabled();
    const posts: string[] = [];
    page.on("request", (entry) => {
      if (entry.method() === "POST" && /\/(dice\/roll|rules-preview|typed-damage\/apply)$/.test(entry.url())) {
        posts.push(entry.url().split("/").at(-1)!);
      }
    });
    await summary.click();
    const launch = page.getByRole("button", { name: "Use total as damage", exact: true });
    const verifyPath = "/rolls/" + result.id + "/verify";
    await routeOnce(page, "**" + verifyPath, (route) => route.fulfill({
      json: { verified: true, rollId: result.id, formula: result.formula, expected: { total: result.total }, recomputed: { total: 99 } }
    }));
    await launch.click();
    const dialog = page.getByRole("dialog", { name: "Damage from chat" });
    await expect(dialog.getByRole("alert")).toContainText("could not verify");
    await expect(dialog.getByLabel("Typed damage amount")).toHaveCount(0);
    const replay = page.waitForResponse((r) => r.url().endsWith(verifyPath));
    await button(dialog, "Check again").click();
    expect((await (await replay).json()).verified).toBe(true);
    await expect(dialog.getByLabel("Typed damage amount")).toHaveValue(String(result.total));
    await expect(dialog.getByLabel("Typed damage amount")).not.toBeEditable();
    await expect(dialog).toContainText("Recipients · 0");
    await expect(dialog.getByLabel("Typed damage type")).toHaveValue("");
    await expect(dialog).not.toContainText(other.name);
    await expect(button(dialog, "Review typed damage")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(launch).toBeFocused();
    expect(posts).toEqual([]);
    await launch.click();
    await dialog.getByRole("checkbox", { name: actor.name, exact: true }).check();
    await dialog.getByLabel("Typed damage type").selectOption("bludgeoning");
    await dialog.getByLabel("Damage for Amber").selectOption("half");
    expect(posts).toEqual([]);
    await capture(page, info, "roll-damage-source");
    await page.setViewportSize({ width: 390, height: 750 });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    const amount = Math.floor(result.total / 2);
    const preview = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/rules-preview"));
    await button(dialog, "Review typed damage").click();
    expect((await preview).request().postDataJSON()).toEqual({
      operation: "typed-damage", prepare: true, amount: result.total, damageType: "bludgeoning",
      targetActorIds: [], targetDamages: [{ actorId: actor.id, amount }]
    });
    await expect(dialog).toContainText("HP " + hp(actor) + " → " + (hp(actor) - amount));
    await expect(button(dialog, "Apply typed damage")).toBeDisabled();
    expect(hp(await read(actor))).toBe(hp(actor));
    await capture(page, info, "roll-damage-phone");
    await dialog.getByLabel("Confirm exact typed damage review").check();
    await button(dialog, "Apply typed damage").click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => hp(await read(actor))).toBe(hp(actor) - amount);
    expect(hp(await read(other))).toBe(hp(other));
    expect(posts).toEqual(["rules-preview", "apply"]);
  });
});
