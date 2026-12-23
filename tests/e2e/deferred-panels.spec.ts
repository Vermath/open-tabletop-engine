import { expectEmberTable } from "./table-seats.js";
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";

async function loginAsDemoGm(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
}

async function openServerAdmin(page: Page) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(panel).toBeVisible();
  await panel.locator(".manage-category-button", { hasText: "Server Admin" }).click();
}

test("a deferred workspace reports loading, survives one chunk failure, and reloads the authenticated campaign", async ({ page }) => {
  // Two cold page loads plus an intentionally failed administration chunk.
  test.slow();
  await loginAsDemoGm(page);

  let adminReads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname.startsWith("/api/v1/admin/")) adminReads++;
  });
  let releaseChunk!: () => void;
  const chunkReleased = new Promise<void>((resolve) => { releaseChunk = resolve; });
  const chunkPattern = /\/(?:src\/admin-panel\.tsx|assets\/admin-panel-[\w-]+\.js)(?:\?|$)/;
  const failOnce = async (route: Route) => {
    await chunkReleased;
    await route.abort("failed");
  };
  await page.route(chunkPattern, failOnce);

  await openServerAdmin(page);
  await expect(page.getByRole("status").filter({ hasText: "Loading server administration" })).toBeVisible();
  releaseChunk();
  const failure = page.getByRole("alert").filter({ hasText: "server administration" });
  await expect(failure).toContainText("could not be loaded");
  expect(adminReads).toBe(0);

  await page.unroute(chunkPattern, failOnce);
  await failure.getByRole("button", { name: "Reload workspace" }).click();
  await expectEmberTable(page);
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();

  await openServerAdmin(page);
  await expect(page.locator(".admin-panel")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Server health" })).toBeVisible({ timeout: 20_000 });
  expect(adminReads).toBeGreaterThan(0);
  await page.getByRole("navigation", { name: "Server areas" }).getByRole("button", { name: /People & sign-in/ }).click();
  await expect(page.getByRole("heading", { name: "Demo GM", exact: true }).filter({ visible: true }).first()).toBeVisible();
});
