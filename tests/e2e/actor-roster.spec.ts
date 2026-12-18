import { expect } from "@playwright/test";
import { openTable, test } from "./active-scene-fixture.js";
import { tableSeat } from "./table-seats.js";

test("the roster presents a readable name, local art and hit points to the appropriate seat", async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 810 });
  await tableSeat(page, "gm");
  const party = page.getByRole("region", { name: "Party" });
  const valen = party.getByRole("button", { name: "Valen Ash Fighter", exact: true });
  await expect(valen).toHaveAccessibleDescription(/\d+ of \d+ HP/);
  await valen.click();
  await expect(valen).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#workspace-inspector").getByRole("heading", { name: "Valen Ash", exact: true })).toBeVisible();
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("gm-roster.png"), animations: "disabled" });
  }
});

test("the GM can drag an unplaced party member onto the map and keep the scene name in Prep", async ({ page, activeTestScene }, info) => {
  test.setTimeout(70_000);
  const map = await openTable(page, activeTestScene.name);
  const actor = page.getByRole("region", { name: "Party" }).getByRole("button", { name: "Valen Ash Fighter", exact: true });
  await expect(actor).toHaveAttribute("draggable", "true");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: activeTestScene.name, exact: true })).toBeVisible();
  await expect(map).toBeVisible();
  const posting = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/" + activeTestScene.id + "/tokens"));
  await actor.dragTo(map);
  const response = await posting;
  expect(response.ok(), await response.text()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ actorId: "act_valen", name: "Valen Ash", disposition: "friendly" });
  await expect(actor).toHaveAttribute("draggable", "false");
  await expect(map.locator("[data-token-id]")).toHaveCount(1);
  await actor.press("Enter");
  await expect(actor).toHaveAttribute("aria-pressed", "true");
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("party-place.png"), animations: "disabled" });
});
