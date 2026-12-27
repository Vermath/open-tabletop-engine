import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableSeat } from "./table-seats.js";

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  }
}

function watchRolls(page: Page) {
  const sent: { formula: string; visibility: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/dice/roll")) sent.push(request.postDataJSON());
  });
  return sent;
}

test("a GM compares advantage, moves the target with arrows and deliberately rolls from the tray", async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1360, height: 800 });
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const rolls = watchRolls(page);
  const tray = page.getByRole("textbox", { name: "Dice formula" });
  const launch = page.getByRole("button", { name: "Explore dice odds" });
  await tray.fill("1d20+5");
  await page.getByLabel("Dice roll visibility").selectOption("gm_only");
  await capture(page, info, "tray");
  await launch.focus();
  await launch.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Dice odds" });
  const a = dialog.getByRole("region", { name: "Formula A results" });
  const b = dialog.getByRole("region", { name: "Formula B results" });
  const target = dialog.getByRole("spinbutton", { name: "Target total" });
  await expect(target).toHaveValue("15");
  await expect(a.getByText("55%", { exact: true })).toBeVisible();
  await expect(a.getByText("11/20 exact chance")).toBeVisible();
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(dialog.getByLabel("Formula B", { exact: true })).toHaveValue("adv+5");
  await expect(b.getByText("79.75%", { exact: true })).toBeVisible();
  await expect(dialog.getByText("B is 24.75 percentage points higher than A.", { exact: true })).toBeVisible();
  await capture(page, info, "advantage-comparison");
  await a.getByRole("slider").press("ArrowRight");
  await expect(target).toHaveValue("16");
  await expect(b.getByText("75%", { exact: true })).toBeVisible();
  await dialog.getByRole("combobox", { name: "Success condition" }).selectOption("exactly");
  await expect(a.getByText("5%", { exact: true })).toBeVisible();
  await dialog.getByLabel("Formula B", { exact: true }).press("Enter");
  await expect(dialog).toBeVisible();
  expect(rolls).toEqual([]);
  await dialog.getByRole("button", { name: "Use B in tray" }).click();
  await expect(tray).toHaveValue("adv+5");
  await expect(page.getByLabel("Dice roll visibility")).toHaveValue("gm_only");
  expect(rolls).toEqual([]);
  const rolled = page.waitForResponse((response) => response.url().endsWith("/dice/roll") && response.request().method() === "POST");
  await tray.press("Enter");
  const result = await rolled;
  expect(result.ok(), result.ok() ? undefined : await result.text()).toBe(true);
  expect(rolls).toMatchObject([{ formula: "adv+5", visibility: "gm_only" }]);
  await page.getByRole("button", { name: "Hide dice" }).click();
  await expect(launch).toHaveCount(0);
  await page.getByRole("button", { name: "Show dice" }).click();
  await expect(launch).toBeVisible();
  await expect(tray).toHaveValue("adv+5");
});

test("unbounded rolls keep their original formula while a player explores finite alternatives", async ({ page }, info) => {
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Chat");
  const sent = watchRolls(page);
  const tray = page.getByRole("textbox", { name: "Dice formula" });
  await tray.fill("1d6!");
  const launch = page.getByRole("button", { name: "Explore dice odds" });
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "Dice odds" });
  await expect(dialog.getByText(/Exploding dice/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Use in tray" })).toBeDisabled();
  await capture(page, info, "unsupported");
  const formula = dialog.getByLabel("Formula A", { exact: true });
  await formula.fill("4d6dl1");
  await dialog.getByLabel("Target total").fill("18");
  await expect(dialog.getByText("1.62%", { exact: true })).toBeVisible();
  await capture(page, info, "drop-low");
  await formula.fill("1d6r3");
  await dialog.getByLabel("Success condition").selectOption("exactly");
  await dialog.getByLabel("Target total").fill("3");
  await expect(dialog.getByText("0%", { exact: true })).toBeVisible();
  await dialog.getByText("All totals and exact odds", { exact: true }).click();
  const table = dialog.getByRole("table", { name: "Exact outcomes for formula A" });
  await table.getByRole("button", { name: "Set target to 4", exact: true }).click();
  await expect(dialog.getByLabel("Target total")).toHaveValue("4");
  await expect(dialog.getByText("1/5 exact chance")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect(tray).toHaveValue("1d6!");
  expect(sent).toEqual([]);
});

test.describe("touch dice odds", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

  test("a phone player can pick a bar and compare rolls without posting", async ({ page }, info) => {
    await tableSeat(page, "player");
    await page.getByRole("button", { name: "Chat · full screen" }).tap();
    const sent = watchRolls(page);
    const tray = page.getByRole("textbox", { name: "Dice formula" });
    await tray.fill("2d6");
    await page.getByRole("button", { name: "Explore dice odds" }).tap();
    const dialog = page.getByRole("dialog", { name: "Dice odds" });
    const comparison = dialog.getByRole("combobox", { name: "Success condition" });
    expect(await comparison.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    await dialog.getByLabel("Target total").fill("10");
    const chart = dialog.getByRole("slider");
    await chart.tap();
    await expect(dialog.getByLabel("Target total")).toHaveValue("7");
    await expect(dialog.getByText("58.33%", { exact: true })).toBeVisible();
    await capture(page, info, "phone-odds");
    await dialog.getByRole("button", { name: "Compare", exact: true }).tap();
    await expect(dialog.getByLabel("Formula B", { exact: true })).toHaveValue("1d12");
    await expect(dialog.getByText("B is 8.33 percentage points lower than A.", { exact: true })).toBeVisible();
    await expect.poll(() => dialog.evaluate((element) => [element, element.querySelector(".odds-content")!]
      .every((node) => node.scrollWidth <= node.clientWidth))).toBe(true);
    await capture(page, info, "phone-compare");
    await dialog.getByRole("button", { name: "Use B in tray" }).tap();
    await expect(tray).toHaveValue("1d12");
    expect(sent).toEqual([]);
  });
});
