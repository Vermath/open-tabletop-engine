import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

const base = tableApi + "/campaigns/camp_demo";
const rulesUrl = base + "/table-rules";
const toolsUrl = base + "/table-tools";
const launcher = (page: Page) => page.getByRole("button", { name: "Table tools", exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Table tools", exact: true });
const headers = () => ({ "idempotency-key": "rule-" + randomUUID() });

interface Clock { id: string; label: string; updatedAt: string }

async function clockAction(page: Page, label: string, filled: number | "add" | "remove") {
  const before = await page.request.get(toolsUrl);
  expect(before.ok(), await before.text()).toBe(true);
  const tools = await before.json();
  const clock = (tools.clocks as Clock[]).find((row) => row.label === label);
  if (!clock && filled === "remove") return;
  const data = filled === "add" ? { action: "clock.add", label, segments: 4, color: "gold", expectedUpdatedAt: tools.updatedAt }
    : { action: filled === "remove" ? "clock.remove" : "clock.set", id: clock!.id,
      expectedUpdatedAt: clock!.updatedAt, ...(typeof filled === "number" && { filled }) };
  const result = await page.request.post(toolsUrl, { headers: headers(), data });
  expect(result.ok(), await result.text()).toBe(true);
  return ((await result.json()).clocks as Clock[]).find((row) => row.label === label);
}

async function cleanup(page: Page, name: string, label: string) {
  const current = await page.request.get(rulesUrl);
  expect(current.ok(), await current.text()).toBe(true);
  let board = await current.json();
  const remove = board.rules.find((row: { name: string }) => row.name === name);
  const post = async (data: Record<string, unknown>) => {
    const response = await page.request.post(rulesUrl, { headers: headers(),
      data: { ...data, expectedUserId: "usr_demo_gm", expectedUpdatedAt: board.updatedAt } });
    expect(response.ok(), await response.text()).toBe(true);
    board = await response.json();
  };
  if (remove) await post({ action: "delete", id: remove.id });
  if (board.paused) await post({ action: "pause", paused: false });
  await clockAction(page, label, "remove");
}

test("a GM previews table rules, reviews a trigger and opts into automatic runs with pause and private history", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! }, reducedMotion: "reduce" });
  const player = await other.newPage();
  const id = randomUUID().slice(0, 6);
  const name = "Hidden sentries " + id;
  const label = "Alarm " + id;
  const reminder = "Bring in the guards " + id;
  const publicLine = "A distant bell rings " + id;
  const automatic = "The bell rings again " + id;
  const panel = dialog(page);
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const choose = (name: string) => panel.getByRole("combobox", { name, exact: true });
  const field = (name: string) => panel.getByRole("textbox", { name, exact: true });
  const capture = async (file: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(file + ".png"), animations: "disabled" });
  };
  let created = false;
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await launcher(player).click();
    await expect(dialog(player).getByRole("tab", { name: "Rules" })).toHaveCount(0);
    await player.keyboard.press("Escape");
    await selectInspectorPanel(player, "Chat");
    expect((await player.request.get(rulesUrl)).status()).toBe(403);

    const clock = await clockAction(page, label, "add");
    created = true;
    await launcher(page).click();
    await panel.getByRole("tab", { name: "Clocks" }).click();
    await expect(panel.getByRole("meter", { name: label })).toBeVisible();
    await panel.getByRole("tab", { name: "Rules" }).click();
    await button("New rule").click();
    await field("Rule name").fill(name);
    await choose("When").selectOption("clock");
    await choose("Trigger clock").selectOption(clock!.id);
    await field("GM reminder").fill(reminder);
    await field("Public chat").fill(publicLine);
    await expect(panel.getByRole("tabpanel")).toContainText("Draft saved on this device");
    await button("Back from rule editor").click();
    await expect(panel.getByRole("button").filter({ hasText: name })).toHaveCount(0);
    expect(await (await page.request.get(rulesUrl)).text()).not.toContain(reminder);
    await button("New rule").click();
    await expect(panel.getByRole("tabpanel")).toContainText("Draft restored from this device");
    await expect(field("Rule name")).toHaveValue(name);
    await expect(field("GM reminder")).toHaveValue(reminder);
    await expect(choose("Trigger clock")).toHaveValue(clock!.id);
    await expect(choose("Run mode")).toHaveValue("review");
    await capture("rule-editor");
    await button("Save draft").click();
    await expect(panel.getByText("Activation preview", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("otte:draft:table-rule:")))).toEqual([]);
    await expect(panel).toContainText(reminder);
    await expect(panel).toContainText(publicLine);
    await button("Arm rule").click();
    await expect(button("Disable rule")).toBeVisible();
    await button("Close table tools").click();
    await clockAction(page, label, 4);
    await expect(launcher(page)).toHaveText("Review 1");
    await expect(page.getByText("Review · " + name, { exact: true })).toBeVisible();
    await expect(player.getByText(publicLine, { exact: true })).toHaveCount(0);
    await launcher(page).click();
    await expect(button("Approve and run")).toBeVisible();
    await capture("rule-review");
    await button("Approve and run").click();
    await expect(button("Approve and run")).toHaveCount(0);
    await expect(player.getByText(publicLine, { exact: true }).first()).toBeVisible();
    await expect(player.getByText(reminder)).toHaveCount(0);

    await clockAction(page, label, 0);
    await panel.getByRole("button").filter({ hasText: name }).click();
    await button("Edit").click();
    await choose("Run mode").selectOption("automatic");
    await field("Public chat").fill(automatic);
    await panel.getByRole("checkbox", { name: "Keep armed after use" }).check();
    await button("Save draft").click();
    await expect(button("Arm rule")).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeVisible();
    await panel.getByRole("checkbox", { name: /Allow this rule/ }).check();
    await expect(button("Arm rule")).toBeEnabled();
    expect(await panel.getByRole("tabpanel").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await capture("rule-automatic-phone");
    await button("Arm rule").click();
    await expect(button("Disable rule")).toBeVisible();
    await button("Pause rules").click();
    await expect(button("Resume rules")).toBeVisible();
    await clockAction(page, label, 4);
    const paused = await (await player.request.get(base + "/snapshot")).text();
    expect(paused).not.toContain(automatic);
    await button("Resume rules").click();
    await expect(button("Pause rules")).toBeVisible();
    await panel.getByRole("tab", { name: "Clocks" }).click();
    await clockAction(page, label, 3);
    await expect(panel.getByRole("meter", { name: label })).toHaveAttribute("aria-valuenow", "3");
    // Let the automatic rule fire, but hold its new history until a second
    // clock update has arrived. A stale snapshot must not roll back the clock
    // or leave the GM without the rule outcome.
    let held = false;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/v1/campaigns/camp_demo/snapshot*", async (route) => {
      if (held) return route.continue();
      const response = await route.fetch();
      const history = (await response.json()).tableRules?.history;
      if (history?.some((entry: { name: string; detail: string }) => entry.name === name && entry.detail.includes(automatic))) {
        held = true;
        await pending;
      }
      await route.fulfill({ response });
    });
    const alarm = panel.getByRole("meter", { name: label });
    try {
      await button("Advance " + label).click();
      await expect(alarm).toHaveAttribute("aria-valuenow", "4");
      await expect.poll(() => held).toBe(true);
      await clockAction(page, label, 2);
      await expect(alarm).toHaveAttribute("aria-valuenow", "2");
    } finally {
      release();
    }
    const feedback = panel.getByRole("button", { name: new RegExp("Ran · " + name) });
    await expect(feedback).toBeVisible();
    await expect(alarm).toHaveAttribute("aria-valuenow", "2");
    await capture("rule-feedback-phone");
    await feedback.click();
    await expect(player.getByText(automatic, { exact: true }).first()).toBeVisible();
    const snapshot = await (await player.request.get(base + "/snapshot")).text();
    expect(snapshot).toContain(automatic);
    for (const secret of [name, reminder, "tableRules"]) expect(snapshot).not.toContain(secret);
    await expect(panel.getByRole("tab", { name: "Rules" })).toHaveAttribute("aria-selected", "true");
    await button("History").click();
    await expect(panel.getByRole("article").filter({ hasText: name })).toHaveCount(2);
    await expect(panel).toContainText("Ran automatically");
    await expect(panel).toContainText("GM confirmed");
    await capture("rule-history-phone");
    await button("Back to rules").click();
    await panel.getByRole("button").filter({ hasText: name }).click();
    await button("Delete").click();
    await button("Confirm deletion").click();
    await expect(button("New rule")).toBeVisible();
  } finally {
    await other.close();
    if (created) await cleanup(page, name, label);
  }
});
