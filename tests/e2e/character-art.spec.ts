import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openCreatorStep } from "./creator-steps.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

/** A small painted face, made in the browser so the test needs no image files. */
async function portrait(page: Page, color: string) {
  const url = await page.evaluate((fill) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 400 });
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = fill;
    paint.fillRect(0, 0, 300, 400);
    paint.fillStyle = "#f2d6b3";
    paint.beginPath();
    paint.arc(150, 170, 90, 0, Math.PI * 2);
    paint.fill();
    return canvas.toDataURL("image/png");
  }, color);
  return { name: "face.png", mimeType: "image/png", buffer: Buffer.from(url.split(",")[1]!, "base64") };
}

const loaded = (page: Page, within: string) => page.locator(`${within} img`).first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0);

for (const [device, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`a new character gets a picture that follows them to the sheet and the map · ${device}`, async ({ page }, info) => {
    test.setTimeout(80_000);
    const table = "Gallery " + randomUUID().slice(0, 8);
    const campaign = await temporaryCampaign(page, table, "dnd-5e-srd");
    try {
      await page.setViewportSize(viewport);
      await page.goto(campaign.live);
      await expectCurrentCampaign(page, table);
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox", { name: "Command palette search" }).fill("Create a character");
      await page.keyboard.press("Enter");
      const panel = page.getByRole("dialog", { name: "Character creator" });
      await panel.getByRole("radio", { name: /^Fighter/ }).click();
      await panel.getByRole("button", { name: "Quick build", exact: true }).click();
      await openCreatorStep(panel, "Finish");
      await panel.getByRole("textbox", { name: "Character name" }).fill("Brannoc");
      await panel.getByLabel("Character picture", { exact: true }).setInputFiles(await portrait(page, "#26466d"));
      await expect(panel.getByRole("button", { name: "Use another picture" })).toBeVisible();
      await expect.poll(() => loaded(page, ".character-art-frame")).toBe(true);
      // Going back to another step must not lose it.
      await openCreatorStep(panel, "Class");
      await openCreatorStep(panel, "Finish");
      await expect.poll(() => loaded(page, ".character-art-frame")).toBe(true);
      await panel.locator(".character-art").scrollIntoViewIfNeeded();
      if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("creator.png") });
      const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/art"));
      await panel.getByRole("button", { name: "Create character", exact: true }).click();
      const response = await saved;
      expect(response.ok(), await response.text()).toBe(true);
      const { actor, asset } = await response.json();
      expect(actor.imageAssetId).toBe(asset.id);
      await expect(panel).toBeHidden();
      const change = page.getByRole("button", { name: "Change Brannoc’s picture" }).first();
      await expect(change).toBeVisible();
      await expect.poll(() => loaded(page, ".actor-portrait-edit")).toBe(true);

      // The token takes the same face without anyone choosing it.
      const headers = { "idempotency-key": randomUUID() };
      const [scene] = await (await page.request.get(`${tableApi}/campaigns/${campaign.id}/scenes`)).json();
      const placed = await page.request.post(`${tableApi}/scenes/${scene.id}/tokens`, { headers, data: { actorId: actor.id, name: "Brannoc", x: 100, y: 100, expectedUpdatedAt: scene.updatedAt } });
      expect(placed.ok(), await placed.text()).toBe(true);
      expect((await placed.json()).imageAssetId).toBe(asset.id);

      await change.click();
      const editor = page.getByRole("dialog", { name: "Brannoc’s picture" });
      const again = page.waitForResponse((result) => result.request().method() === "POST" && result.url().endsWith("/art"));
      await editor.getByLabel("Character picture", { exact: true }).setInputFiles(await portrait(page, "#6d2626"));
      expect((await (await again).json()).tokenCount).toBe(1);
      if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("sheet.png") });
      const removed = page.waitForResponse((result) => result.request().method() === "PUT" && result.url().endsWith("/art"));
      await editor.getByRole("button", { name: "Remove picture" }).click();
      expect((await (await removed).json()).actor.imageAssetId).toBeUndefined();
      await expect(editor.locator(".character-art-frame img")).toHaveCount(0);
      await editor.getByRole("button", { name: "Done", exact: true }).click();
      await expect(editor).toBeHidden();
    } finally {
      await campaign.remove();
    }
  });
}
