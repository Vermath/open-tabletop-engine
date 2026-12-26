import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { DndCustomContentResult } from "../../packages/api-client/src/index.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

function gate() {
  let reached = false;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return { hold() { reached = true; return pending; }, reached: () => reached, release };
}

test("a GM builds a homebrew hero whose player can use the authored feature", async ({ page: gm, browser }) => {
  test.setTimeout(120_000);
  const title = "Lockkeeper " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  const player = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  try {
    await campaign.invitePlayer(player);
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");

    const builder = gm.locator("section.dnd-custom-content");
    const form = builder.locator("form.custom-content-form");
    const examples = {
      class: "Lockkeeper", subclass: "Ninth Lock", species: "Otterfolk", background: "Boater",
      feat: "Steady hands", item: "Reed spear", spell: "River stone",
    };
    for (const [kind, name] of Object.entries(examples)) {
      await form.getByRole("combobox", { name: "Content type" }).selectOption(kind);
      await form.getByRole("button", { name: "Try example · " + name }).click();
      if (kind === "class") await form.getByRole("textbox", { name: "Dice formula" }).fill("2d6+6");
      await form.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(form.getByRole("article", { name: "Custom content preview" })).toContainText(name);
      await form.getByRole("button", { name: "Create reviewed content" }).click();
      await form.getByRole("button", { name: "New", exact: true }).click();
    }

    await builder.getByRole("button", { name: "Build or update a character" }).click();
    const workshop = builder.getByRole("region", { name: "Character workshop" });
    await workshop.getByRole("combobox", { name: "Character owner" }).selectOption("usr_demo_player");
    await workshop.getByRole("textbox", { name: "Character name" }).fill("Neva Finch");
    for (const name of Object.values(examples)) await workshop.getByRole("checkbox", { name }).check();
    await workshop.getByRole("combobox", { name: "Character size" }).selectOption("small");
    await workshop.getByRole("combobox", { name: "Wisdom" }).selectOption("15");
    const skills = workshop.getByRole("group", { name: /Class skills/ });
    await skills.getByRole("checkbox", { name: /Nature/i }).check();
    await skills.getByRole("checkbox", { name: /Perception/i }).check();

    // Recover local selections. A review from the old page grants no authority to save.
    await workshop.getByRole("button", { name: "Preview character" }).click();
    const review = workshop.getByRole("article", { name: "Character review" });
    await expect(review).toContainText("Neva Finch · Lockkeeper 1");
    await gm.reload();
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");
    await builder.getByRole("button", { name: "Resume character workshop" }).click();
    await expect(review).toHaveCount(0);
    await expect(workshop.getByRole("combobox", { name: "Character owner" })).toHaveValue("usr_demo_player");
    await workshop.getByRole("button", { name: "Preview character" }).click();
    await expect(review).toContainText("Sound the channel · 2d6+6");
    await expect(review).toContainText("River stone");
    const apply = tableRoute(campaign.url + "/dnd/custom-content/characters/apply");
    const saved = gm.waitForResponse((r) => apply(r.url()) && r.request().method() === "POST");
    await workshop.getByRole("button", { name: "Create reviewed character" }).click();
    const receipt = await saved;
    expect(receipt.ok(), await receipt.text()).toBe(true);
    const { actorId } = await receipt.json();
    await workshop.getByRole("button", { name: "Open character sheet" }).click();
    await expect(gm.locator(".inspector summary").filter({ hasText: "Campaign rules · 7" })).toBeVisible();

    await player.goto(campaign.live);
    await expectCurrentCampaign(player, title);
    await player.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: "Neva Finch" }).click();
    const rules = player.locator(".inspector details").filter({ hasText: "Campaign rules · 7" });
    await rules.locator(":scope > summary").click();
    await expect(rules).toContainText("Lockkeeper option at level 3");
    await expect(rules).toContainText("swim 35 ft.");
    await player.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = player.getByRole("region", { name: "Actor action sheet" });
    await expect(sheet.locator(".actor-action-card", { hasText: "Slipstream" })).toHaveCount(0);
    const card = sheet.locator(".actor-action-card", { hasText: "Sound the channel" });
    await expect(card).toContainText("2d6+6");
    await card.getByRole("button", { name: "Preview" }).click();
    const roll = tableRoute(campaign.url + "/systems/dnd-5e-srd/actors/" + actorId + "/roll");
    const committed = player.waitForResponse((r) => roll(r.url()) && r.request().method() === "POST" &&
      r.request().postDataJSON().commit !== false);
    await card.getByRole("button", { name: "Use Sound the channel now" }).click();
    expect(await (await committed).json()).toMatchObject({ roll: { formula: "2d6+6" } });
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("a GM builds an ability that spends a resource and a feature that builds it", async ({ page: gm }) => {
  test.setTimeout(90_000);
  const title = "Fury " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  try {
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");
    const builder = gm.locator("section.dnd-custom-content");
    const form = builder.locator("form.custom-content-form");
    await form.getByRole("combobox", { name: "Content type" }).selectOption("class");
    await form.getByRole("button", { name: "Try example · Lockkeeper" }).click();

    await form.getByRole("button", { name: "Add resource" }).click();
    await form.getByRole("textbox", { name: "Resource 1 name" }).fill("Fury");
    await form.getByRole("checkbox", { name: "Starts empty and builds up" }).check();
    const feature = form.locator(".homebrew-feature").filter({ has: gm.getByRole("textbox", { name: "Feature 1 name" }) });
    await feature.locator("summary", { hasText: "Works by itself" }).click();
    await feature.getByRole("button", { name: "Add an ability to use" }).click();
    const ability = feature.getByRole("group", { name: "Feature 1 ability" });
    await ability.getByRole("combobox", { name: "Saving throw" }).selectOption("dexterity");
    await ability.getByRole("textbox", { name: "Damage dice", exact: true }).fill("2d6");
    await ability.getByRole("combobox", { name: "Damage type", exact: true }).selectOption("slashing");
    await ability.locator("summary", { hasText: "What it does by itself" }).click();
    await ability.getByRole("combobox", { name: "Area" }).selectOption("emanation");
    await ability.getByRole("spinbutton", { name: "Radius (feet)" }).fill("10");
    await ability.getByRole("combobox", { name: "Who it reaches" }).selectOption("enemies");
    await ability.getByRole("combobox", { name: "Costs", exact: true }).selectOption("fury");
    await ability.getByRole("spinbutton", { name: "Costs (points)" }).fill("2");
    await feature.getByRole("button", { name: "Add something that happens by itself" }).click();
    await expect(feature.getByRole("group", { name: "Feature 1 trigger 1" })).toBeVisible();

    await form.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(form.getByRole("article", { name: "Custom content preview" })).toContainText("Lockkeeper");
    const create = gm.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/dnd/custom-content"));
    await form.getByRole("button", { name: "Create reviewed content" }).click();
    const response = await create;
    expect(response.ok(), await response.text()).toBe(true);

    // A saved entry opens with every part still in place.
    await builder.getByRole("list", { name: "Campaign custom content" }).getByRole("button", { name: "Edit" }).first().click();
    await expect(form.getByRole("textbox", { name: "Resource 1 name" })).toHaveValue("Fury");
    await expect(feature.locator("summary", { hasText: "Works by itself" })).toContainText("Costs 2 fury");
  } finally {
    await campaign.remove();
  }
});

test("typing through a homebrew save keeps the next edit without overwriting another GM's changes", async ({ page: gm, request: other }) => {
  const title = "Spell revisions " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  const headers = () => ({ "idempotency-key": randomUUID() });
  const receipt = gate();
  try {
    // The request fixture has its own cookie jar, separate from the GM's page.
    await expect(await other.post(tableApi + "/auth/login", { data: { email: "player@example.test" } })).toBeOK();
    const invitation = await gm.request.post(campaign.url + "/invites", {
      headers: headers(), data: { email: "player@example.test", role: "gm" },
    });
    await expect(invitation).toBeOK();
    const { token, invite } = await invitation.json();
    const joined = await other.post(tableApi + "/invites/accept", {
      headers: headers(), data: { token, expectedUpdatedAt: invite.updatedAt },
    });
    await expect(joined).toBeOK();
    expect(await joined.json()).toMatchObject({ membership: { role: "gm", userId: "usr_demo_player" } });
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");
    const form = gm.locator("form.custom-content-form");
    const damage = form.getByRole("textbox", { name: "Damage formula" });
    const preview = form.getByRole("button", { name: "Preview", exact: true });
    const save = form.getByRole("button", { name: "Save reviewed update" });
    await form.getByRole("combobox", { name: "Content type" }).selectOption("spell");
    await form.getByRole("button", { name: "Try example · River stone" }).click();
    await preview.click();
    await form.getByRole("button", { name: "Create reviewed content" }).click();
    await expect(save).toBeVisible();
    const content = campaign.url + "/dnd/custom-content";
    const current = async () => {
      const response = await gm.request.get(content);
      await expect(response).toBeOK();
      return (await response.json() as DndCustomContentResult[]).find(row => row.item.name === "River stone")!;
    };
    const endpoint = content + "/" + (await current()).item.id;
    const matches = tableRoute(endpoint);
    const waitForPatch = () => gm.waitForResponse(response => response.request().method() === "PATCH" && matches(response.url()));

    // The server accepted 5d6. Keep typing while the browser waits for that receipt.
    await gm.route(matches, async route => {
      const response = await route.fetch();
      await receipt.hold();
      await route.fulfill({ response });
    }, { times: 1 });
    await damage.fill("5d6");
    await preview.click();
    await save.click();
    await expect.poll(receipt.reached).toBe(true);
    const first = await current();
    expect(first.draft.data.damageFormula).toBe("5d6");
    await damage.fill("7d6");
    receipt.release();
    await expect(save).toBeDisabled();
    await expect(damage).toHaveValue("7d6");
    await expect(preview).toBeEnabled();
    await preview.click();
    const [second] = await Promise.all([waitForPatch(), save.click()]);
    expect(second.ok()).toBe(true);
    expect(second.request().postDataJSON().expectedUpdatedAt).toBe(first.item.updatedAt);
    const latest = await current();
    expect(await second.json()).toMatchObject({
      item: { id: first.item.id, updatedAt: latest.item.updatedAt }, draft: { data: { damageFormula: "7d6" } },
    });
    expect(latest.draft.data.damageFormula).toBe("7d6");
    expect(latest.item.updatedAt).not.toBe(first.item.updatedAt);
    await expect(damage).toHaveValue("7d6");
    await expect(save).toBeDisabled();
    await expect(form.getByRole("article", { name: "Custom content preview" })).toHaveCount(0);

    // Only this form's own acknowledgement may advance its revision.
    await damage.fill("9d6");
    await preview.click();
    await expect(save).toBeEnabled();
    await expect(await other.patch(endpoint, {
      headers: headers(),
      data: { ...latest.draft, data: { ...latest.draft.data, damageFormula: "8d6" }, expectedUpdatedAt: latest.item.updatedAt },
    })).toBeOK();
    const [conflict] = await Promise.all([waitForPatch(), save.click()]);
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "stale_write", resourceId: latest.item.id });
    await expect(form.getByRole("alert")).toContainText("Custom content changed after this edit was reviewed");
    await expect(damage).toHaveValue("9d6");
    expect((await current()).draft.data.damageFormula).toBe("8d6");
  } finally {
    receipt.release();
    await campaign.remove();
  }
});

test("a GM saves a book in one campaign, turns it on in another and brings it up to date", async ({ page: gm }) => {
  test.setTimeout(120_000);
  const title = "Library " + randomUUID().slice(0, 8);
  const home = await temporaryChat(gm, title);
  const away = await temporaryChat(gm, title + " away");
  const apply = gate(), refresh = gate();
  const open = async (campaign: typeof home, name: string) => {
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, name);
    await selectInspectorPanel(gm, "Compendium");
  };
  try {
    await gm.setViewportSize({ width: 1500, height: 960 });
    await open(home, title);
    const builder = gm.locator("section.dnd-custom-content");
    const form = builder.locator("form.custom-content-form");
    const books = builder.getByRole("region", { name: "Books" });
    for (const [kind, name] of [["class", "Lockkeeper"], ["spell", "River stone"]] as const) {
      await form.getByRole("combobox", { name: "Content type" }).selectOption(kind);
      await form.getByRole("button", { name: "Try example · " + name }).click();
      await form.getByRole("button", { name: "Preview", exact: true }).click();
      await form.getByRole("button", { name: "Create reviewed content" }).click();
      await form.getByRole("button", { name: "New", exact: true }).click();
    }
    await books.getByRole("button", { name: "Save entries as a book" }).click();
    await books.getByRole("textbox", { name: "Book name" }).fill(title);
    await books.getByRole("button", { name: "Save book" }).click();
    const book = books.getByRole("listitem", { name: title });
    await expect(book).toContainText("1 class, 1 spell");
    await expect(book).toContainText("On in this campaign");

    await open(away, title + " away");
    await expect(book).toContainText("Off in this campaign");
    await book.getByRole("button", { name: "Turn on" }).click();
    await expect(book).toContainText("On in this campaign");
    const entries = builder.getByRole("list", { name: "Campaign custom content" });
    await expect(entries.getByRole("listitem")).toHaveCount(2);

    // Change the spell here, keep it in the book, then update the first table.
    const spell = entries.getByRole("listitem").filter({ hasText: "River stone" });
    const edit = spell.getByRole("button", { name: "Edit" });
    const damage = form.getByRole("textbox", { name: "Damage formula" });
    const preview = form.getByRole("button", { name: "Preview", exact: true });
    const save = form.getByRole("button", { name: "Save reviewed update" });
    const update = book.getByRole("button", { name: "Update", exact: true });
    const changeSpell = async (formula: string) => {
      await edit.click();
      await damage.fill(formula);
      await preview.click();
      await save.click();
      await expect(book).toContainText("1 changed here");
      await book.getByRole("button", { name: "Save changes to book" }).click();
      await expect(book).not.toContainText("changed here");
      await open(home, title);
      await expect(edit).toBeEnabled();
    };
    await changeSpell("5d6");

    // Hold the write and the refreshed entries independently. The book's
    // button changes to Updating before either request has completed.
    const content = home.url + "/dnd/custom-content";
    await gm.route("**/api/v1/campaigns/" + home.id + "/dnd/rulebooks/*/campaign", async route => {
      await apply.hold();
      await route.continue();
    }, { times: 1 });
    await gm.route(tableRoute(content), async route => {
      const response = await route.fetch();
      await refresh.hold();
      await route.fulfill({ response });
    }, { times: 1 });
    await update.click();
    await expect.poll(apply.reached).toBe(true);
    await expect(book.getByRole("button", { name: "Updating…" })).toBeVisible();
    await expect(edit).toBeDisabled();
    await expect(spell.getByRole("button", { name: "Delete" })).toBeDisabled();
    apply.release();
    await expect.poll(refresh.reached).toBe(true);
    await expect(builder.getByText("Loading campaign custom content…")).toBeVisible();
    await expect(edit).toBeDisabled();
    refresh.release();
    await expect(edit).toBeEnabled();
    await expect(update).toHaveCount(0);
    await edit.click();
    await expect(damage).toHaveValue("5d6");

    // An existing review must survive a failed reload as unsaved fields
    // without giving those fields permission to replace the newer revision.
    await open(away, title + " away");
    await changeSpell("7d6");
    const currentSpell = async () => {
      const response = await gm.request.get(content);
      await expect(response).toBeOK();
      return (await response.json() as DndCustomContentResult[]).find(row => row.item.name === "River stone")!;
    };
    const before = await currentSpell();
    await edit.click();
    await expect(damage).toHaveValue("5d6");
    await damage.fill("9d6");
    await preview.click();
    await expect(save).toBeEnabled();
    await gm.route(tableRoute(content), route => route.fulfill({ status: 503, json: { message: "Entries unavailable" } }), { times: 1 });
    await update.click();
    const retry = builder.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    await expect(edit).toBeDisabled();
    await expect(save).toBeDisabled();
    await retry.click();
    await expect(edit).toBeEnabled();
    await expect(form.getByRole("alert")).toContainText("This entry changed");
    await expect(damage).toHaveValue("9d6");
    await expect(preview).toBeDisabled();
    await expect(save).toBeDisabled();
    const stale = await gm.request.patch(content + "/" + before.item.id, {
      headers: { "idempotency-key": randomUUID() }, data: { ...before.draft, expectedUpdatedAt: before.item.updatedAt },
    });
    expect(stale.status()).toBe(409);
    expect((await currentSpell()).draft.data.damageFormula).toBe("7d6");
    await form.getByRole("button", { name: "Discard edits and load latest version" }).click();
    await expect(damage).toHaveValue("7d6");
    await expect(save).toBeDisabled();
    await preview.click();
    await expect(save).toBeEnabled();

    await book.getByRole("button", { name: "Turn off" }).click();
    await book.getByRole("group", { name: "Confirm for " + title }).getByRole("button", { name: "Turn off" }).click();
    await expect(book).toContainText("Off in this campaign");
    await expect(entries).toHaveCount(0);
    await expect(form.getByRole("alert")).toContainText("This entry is no longer in the campaign");
    await expect(save).toBeDisabled();
    await book.getByRole("button", { name: "Delete" }).click();
    await book.getByRole("button", { name: "Delete book" }).click();
    await expect(book).toHaveCount(0);
  } finally {
    apply.release();
    refresh.release();
    await home.remove();
    await away.remove();
  }
});
