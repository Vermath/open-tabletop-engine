import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { beyondCookieForTests } from "../../apps/api/src/fixtures/beyond.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

const text = "Every harbor knows the tide. Read these rules with care before you play them at the table. ".repeat(4);
const chapter = (...names: string[]) => `<section>${names.map((name) => `<h1>${name}</h1><p>${text}</p>`).join("")}</section>`;
const book = `<style>body{font:10pt serif}h1{font-size:18pt}section{break-after:page;columns:2}</style>
  ${chapter("Tidewarden")}${chapter("Undertow", "Hookblade")}${chapter("Brine Hulk")}${chapter("Standing with the Harbor Guilds")}`;

/** Books and copies belong to the GM, not to a campaign, so they outlive the test's own campaign. */
async function forgetBook(gm: Page, campaignUrl: string, name: string) {
  const { books } = await (await gm.request.get(campaignUrl + "/dnd/rulebooks")).json() as { books: Array<{ id: string; name: string; updatedAt: string }> };
  for (const book of books.filter((row) => row.name === name)) {
    await gm.request.delete(campaignUrl + "/dnd/rulebooks/" + book.id, { params: { expectedUpdatedAt: book.updatedAt }, headers: { "idempotency-key": randomUUID() } });
  }
}
const forgetCopy = (gm: Page, campaignUrl: string) => gm.request.delete(campaignUrl + "/dnd/beyond-copy", { headers: { "idempotency-key": randomUUID() } });

test("a GM turns a PDF into a book, reviews it and turns it on", async ({ page: gm, browser }) => {
  test.setTimeout(120_000);
  const maker = await browser.newPage();
  await maker.setContent(book);
  const pdf = await maker.pdf();
  await maker.close();
  const title = "Harbor " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  const player = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  try {
    await campaign.invitePlayer(player);
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await selectInspectorPanel(gm, "Compendium");
    const books = gm.getByRole("region", { name: "Books" });
    const started = gm.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/dnd/book-readings"));
    await books.getByLabel("Choose a PDF").setInputFiles({ name: "Book_of_Tides.pdf", mimeType: "application/pdf", buffer: pdf });
    // Only text leaves the device, with the headings marked.
    const sent = (await started).postDataJSON() as { name: string; pages: Array<{ page: number; text: string }> };
    expect(sent.name).toBe("Book of Tides");
    expect(sent.pages.map((row) => row.text.split("\n")[0])).toEqual(["# Tidewarden", "# Undertow", "# Brine Hulk", "# Standing with the Harbor Guilds"]);

    const reading = books.getByRole("article", { name: "Book of Tides" });
    await expect(reading).toContainText("3 entries work by themselves, 1 partly by hand, 1 to look at.", { timeout: 30_000 });
    // Nothing reaches the campaign before the review.
    await expect(gm.getByRole("list", { name: "Campaign custom content" })).toHaveCount(0);
    await reading.getByRole("button", { name: "Review", exact: true }).click();
    const entries = reading.getByRole("list", { name: "Entries in Book of Tides" });
    await expect(entries.getByRole("listitem")).toHaveCount(1);
    await expect(entries).toContainText("The book gives another price.");
    await entries.getByRole("checkbox", { name: "Hookblade" }).uncheck();
    await reading.getByRole("combobox", { name: "Show" }).selectOption("");
    await expect(entries.getByRole("listitem").filter({ hasText: "Brine Hulk" })).toContainText("Let its kelp put out torches by hand.");
    await reading.getByRole("textbox", { name: "Book name" }).fill(title);
    await reading.getByRole("button", { name: "Save 4 entries" }).click();

    const saved = books.getByRole("listitem").filter({ hasText: title });
    await expect(saved).toContainText("On in this campaign");
    await expect(saved).toContainText("1 class");
    await expect(reading).toHaveCount(0);
    const library = gm.getByRole("list", { name: "Campaign custom content" });
    await expect(library).toContainText("Tidewarden");
    await expect(library).not.toContainText("Hookblade");

    // Players get neither the reader nor the builders.
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, title);
    await expect(player.getByText("Add a book from a PDF")).toHaveCount(0);
    const refused = await player.request.get(campaign.url + "/dnd/book-readings");
    expect(refused.status()).toBeGreaterThanOrEqual(400);
  } finally {
    await forgetBook(gm, campaign.url, title);
    await player.close();
    await campaign.remove();
  }
});

test("a GM copies their D&D Beyond books once and builds from the copy later", async ({ page: gm, browser }) => {
  test.setTimeout(120_000);
  const title = "Beyond " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  const player = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  try {
    await campaign.invitePlayer(player);
    await forgetCopy(gm, campaign.url);
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await selectInspectorPanel(gm, "Compendium");
    const books = gm.getByRole("region", { name: "Books" });
    await expect(books).toBeAttached();
    await gm.getByRole("button", { name: "Add a rulebook" }).click();
    await expect(books).toBeFocused();
    await expect(books).toBeInViewport();

    const copy = books.getByRole("group", { name: "Copy your D&D Beyond books" });
    await copy.getByRole("button", { name: "Copy from D&D Beyond" }).click();
    const cookie = copy.getByLabel("CobaltSession cookie");
    await cookie.fill("not-the-right-cookie-at-all");
    await copy.getByRole("button", { name: "Start copying" }).click();
    await expect(copy.getByRole("alert")).toContainText("didn’t accept that sign-in", { timeout: 15_000 });
    await copy.getByRole("button", { name: "Copy from D&D Beyond" }).click();
    await expect(cookie).toHaveValue("");
    await expect(cookie).toHaveAttribute("type", "password");
    await cookie.fill(beyondCookieForTests);
    await copy.getByRole("button", { name: "Start copying" }).click();
    const tides = copy.locator("details", { hasText: "Tides of the Harbor" });
    await expect(tides).toContainText("2 spells", { timeout: 20_000 });
    await expect(copy.getByRole("alert")).toHaveCount(0);

    // The copy leaves as a file, and the same file brings it back.
    const [download] = await Promise.all([gm.waitForEvent("download"), copy.getByRole("button", { name: "Download copy" }).click()]);
    const file = await readFile(await download.path());
    expect(file.includes(beyondCookieForTests)).toBe(false);
    await copy.getByRole("button", { name: "Delete copy" }).click();
    await copy.getByRole("button", { name: "Delete copy" }).click();
    await expect(tides).toHaveCount(0);
    await copy.getByLabel("Load a copy").setInputFiles({ name: "copy.json", mimeType: "application/json", buffer: file });

    await tides.locator("summary").click();
    for (const kind of ["1 species", "1 background", "1 feat"]) await tides.getByRole("checkbox", { name: kind }).uncheck();
    await expect(tides.getByRole("checkbox", { name: "Also build the 2 the app already has" })).not.toBeChecked();
    await tides.getByRole("button", { name: "Build 5 with the AI" }).click();
    const reading = books.getByRole("article", { name: "Tides of the Harbor" });
    await reading.getByRole("button", { name: "Review", exact: true }).click({ timeout: 30_000 });
    await reading.getByRole("combobox", { name: "Show" }).selectOption("");
    const entries = reading.getByRole("list", { name: "Entries in Tides of the Harbor" });
    await expect(entries.getByRole("checkbox")).toHaveCount(5);
    await expect(entries).not.toContainText("PDF page");
    await reading.getByRole("textbox", { name: "Book name" }).fill(title);
    await reading.getByRole("button", { name: "Save 5 entries" }).click();
    await expect(books.getByRole("listitem").filter({ hasText: title })).toContainText("On in this campaign");
    await expect(gm.getByRole("list", { name: "Campaign custom content" })).toContainText("Undertow");

    // Players see neither the shortcut nor the copy.
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, title);
    await selectInspectorPanel(player, "Compendium");
    await expect(player.getByRole("textbox", { name: "Search" }).or(player.getByRole("searchbox", { name: "Search" })).first()).toBeVisible();
    await expect(player.getByRole("button", { name: "Add a rulebook" })).toHaveCount(0);
    await expect(player.getByText("Copy your D&D Beyond books")).toHaveCount(0);
    expect((await player.request.get(campaign.url + "/dnd/beyond-copy")).status()).toBeGreaterThanOrEqual(400);
  } finally {
    await forgetBook(gm, campaign.url, title);
    await forgetCopy(gm, campaign.url);
    await player.close();
    await campaign.remove();
  }
});
