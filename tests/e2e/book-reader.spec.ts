import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

const text = "Every harbor knows the tide. Read these rules with care before you play them at the table. ".repeat(4);
const chapter = (...names: string[]) => `<section>${names.map((name) => `<h1>${name}</h1><p>${text}</p>`).join("")}</section>`;
const book = `<style>body{font:10pt serif}h1{font-size:18pt}section{break-after:page;columns:2}</style>
  ${chapter("Tidewarden")}${chapter("Undertow", "Hookblade")}${chapter("Brine Hulk")}${chapter("Standing with the Harbor Guilds")}`;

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
    await reading.getByRole("textbox", { name: "Book name" }).fill("Tides of the Harbor");
    await reading.getByRole("button", { name: "Save 4 entries" }).click();

    const saved = books.getByRole("listitem").filter({ hasText: "Tides of the Harbor" });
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
    await player.close();
    await campaign.remove();
  }
});
