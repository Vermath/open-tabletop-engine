import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

test("revoking and granting lore updates the active player’s Journal and Handouts without a reload", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await context.newPage();
  const campaign = tableApi + "/campaigns/camp_demo";
  const headers = () => ({ "idempotency-key": randomUUID() });
  try {
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    for (const resource of ["journal", "handouts"] as const) {
      const journal = resource === "journal";
      await selectInspectorPanel(player, journal ? "Journal" : "Handouts");
      const title = "Letter from the watch " + randomUUID().slice(0, 8);
      const grant = { visibility: "specific_players", visibleToUserIds: ["usr_demo_player"] };
      const created = await page.request.post(campaign + "/" + resource, {
        headers: headers(),
        data: {
          title, body: "Follow the silver horse", ...grant,
          ...(!journal && { expectedUpdatedAt: (await (await page.request.get(campaign)).json()).updatedAt }),
        },
      });
      expect(created.ok(), await created.text()).toBe(true);
      const record = await created.json();
      const url = tableApi + "/" + resource + "/" + record.id;
      const update = async (changes: object) => {
        const result = await page.request.patch(url, { headers: headers(), data: { ...changes, expectedUpdatedAt: record.updatedAt } });
        expect(result.ok(), await result.text()).toBe(true);
        record.updatedAt = (await result.json()).updatedAt;
      };
      try {
        const view = journal ? player.getByRole("article", { name: "Journal entry " + title })
          : player.getByRole("region", { name: "Handout Library" });
        const open = async (body: string) => {
          if (!journal) await view.getByRole("button").filter({ hasText: title }).click({ timeout: 20_000 });
          await expect(view).toContainText(body, { timeout: 20_000 });
        };
        await open("Follow the silver horse");
        if (journal) {
          await selectInspectorPanel(page, "Journal");
          const article = page.getByRole("article", { name: "Journal entry " + title });
          const note = article.getByLabel("Canon review note for " + title);
          const decision = article.getByLabel("Canon status for " + title);
          await note.fill("Unfinished verdict");
          await decision.selectOption("canonical");
          await page.reload();
          await expectEmberTable(page);
          await selectInspectorPanel(page, "Journal");
          await expect(note).toHaveValue("Unfinished verdict");
          await expect(decision).toHaveValue("in_review");
          expect(await (await page.request.get(url)).text()).not.toContain("Unfinished verdict");
          const remove = article.getByRole("button", { name: "Delete", exact: true });
          await remove.click();
          await expect(article.getByRole("button", { name: "Confirm delete" })).toBeVisible();
          await update({ body: "Follow the silver horse again" });
          await expect(remove).toBeVisible();
          await expect(article.getByRole("button", { name: "Confirm delete" })).toHaveCount(0);
          await expect(article.getByRole("button", { name: "Apply review" })).toBeDisabled();
          await article.getByRole("button", { name: "Discard draft and load latest review" }).click();
          await expect(note).toHaveValue("");
          await note.fill("Private canon note");
          await decision.selectOption("canonical");
          const response = page.waitForResponse((candidate) => candidate.request().method() === "POST" && candidate.url().endsWith("/journal/" + record.id + "/canon-review"));
          await article.getByRole("button", { name: "Apply review" }).click();
          const reviewed = await response;
          expect(reviewed.ok(), await reviewed.text()).toBe(true);
          record.updatedAt = (await reviewed.json()).updatedAt;
          await expect(article.getByRole("button", { name: "Discard review draft" })).toHaveCount(0);
          await expect(view).toContainText("canonical");
          await expect(view).not.toContainText("Private canon note");
          expect(await (await player.request.get(url)).text()).not.toContain("Private canon note");
        }
        await update({ visibility: "gm_only", body: "Private stable location" });
        await expect(player.getByText(title, { exact: true })).toHaveCount(0);
        await expect(player.getByText("Follow the silver horse")).toHaveCount(0);
        await expect(player.getByText("Private stable location")).toHaveCount(0);
        expect((await player.request.get(url)).status()).toBe(404);
        await update({ ...grant, body: "The market at midnight" });
        await open("The market at midnight");
        await expect(view).not.toContainText("Private stable location");
      } finally {
        await page.request.delete(url + "?expectedUpdatedAt=" + encodeURIComponent(record.updatedAt), { headers: headers() });
      }
    }
  } finally {
    await context.close();
  }
});
