import { expect, test, type Page } from "@playwright/test";

async function loadedBoard(page: Page) {
  return page.evaluate(() => performance.getEntriesByType("resource").flatMap(({ name }) => {
    const chunk = /\/assets\/(App|table-support)-[\w-]+\.js$/.exec(new URL(name).pathname);
    return chunk ? [chunk[1]] : [];
  }).sort());
}

test("a new visitor can sign in, review an invite or recover an account before downloading the table", async ({ page }, info) => {
  const failures: string[] = [];
  const writes: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("request", request => {
    if (request.method() !== "GET" && request.url().includes("/api/")) writes.push(request.method() + " " + request.url());
  });
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.goto("/");
  const signIn = page.getByRole("heading", { name: "Sign In" });
  await expect(signIn).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore demo" })).toHaveCount(0);
  if (process.env.OTTE_E2E_EVIDENCE) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("welcome.png") });
  }
  await page.getByRole("button", { name: "Have an invite token?" }).click();
  await expect(page.getByRole("heading", { name: "Accept Invite" })).toBeVisible();
  await page.getByRole("button", { name: "Use sign in instead" }).click();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByLabel("Reset email")).toBeEditable();
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(signIn).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByRole("button", { name: "Forgot password?" })).toBeVisible();
  const help = page.getByRole("button", { name: "Forgot password?" });
  await help.scrollIntoViewIfNeeded();
  await expect(help).toBeInViewport({ ratio: 0.99 });
  expect(await page.locator(".entry-shell").evaluate(shell => shell.scrollWidth <= shell.clientWidth)).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) {
    await page.locator(".entry-shell").evaluate(shell => shell.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath("welcome-phone.png") });
  }
  expect(await loadedBoard(page)).toEqual([]);
  await page.getByRole("button", { name: "Try Blank Canvas" }).click();
  const demo = page.getByRole("region", { name: "Demo mode" });
  await expect(demo).toBeVisible();
  expect(await loadedBoard(page)).toEqual(["App", "table-support"]);
  await demo.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(signIn).toBeVisible();
  await expect(page.getByLabel("Login password")).toHaveValue("");
  expect(writes).toEqual([]);
  expect(failures).toEqual([]);
});
