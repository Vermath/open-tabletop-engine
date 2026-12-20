import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { expectEmberTable, tableSeat } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";

test("an older tab queue needs approval for each action and a replaced seat stays isolated", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 850 });
  await tableSeat(page, "player");
  const mark = randomUUID().slice(0, 8);
  const first = "The hidden road " + mark;
  const attempted: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/chat/messages")) attempted.push(request.postDataJSON().body);
  });
  await page.evaluate(({ first, mark }) => {
    const campaignId = "camp_demo", userId = "usr_demo_player";
    const key = "otte:outbox:1:";
    const post = (body: string) => ({
      kind: "chat", queuedAt: Date.now(), idempotencyKey: "append:review:" + crypto.randomUUID(), userId,
      data: { campaignId, body, visibility: "whisper", type: "whisper", recipientUserIds: ["usr_demo_gm"] },
    });
    sessionStorage.setItem(key + JSON.stringify([campaignId, userId]), JSON.stringify([post(first), post("Remove " + mark)]));
    sessionStorage.setItem(key + JSON.stringify([campaignId, userId, "replaced", "player", "2026-03-02T12:00:00Z"]),
      JSON.stringify([post("Replaced " + mark)]));
  }, { first, mark });
  await page.reload();
  await expectEmberTable(page);
  await selectInspectorPanel(page, "Chat");
  const trigger = page.getByRole("button", { name: "Outbox · Needs review" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Table outbox" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await expect(dialog).toContainText("To Demo GM");
  await expect(dialog).not.toContainText("Replaced " + mark);
  expect(attempted).toEqual([]);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("outbox-legacy.png") });
  const posted = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/chat/messages"));
  await dialog.getByRole("button", { name: "Send first from this seat" }).click();
  const result = await posted;
  expect(result.ok(), await result.text()).toBe(true);
  expect(result.request().postDataJSON()).toMatchObject({
    body: first, expectedUserId: "usr_demo_player", visibility: "whisper", recipientUserIds: ["usr_demo_gm"],
    expectedSeat: { id: expect.any(String), role: "player", createdAt: expect.any(String) },
  });
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Remove queued action 1" }).click();
  await expect(trigger).toHaveCount(0);
  await expect(page.locator(".chat-rail-stream")).toContainText(first);
  expect(attempted).toEqual([first]);
});

test("a phone player can remove an offline draft and deliver a message and attack roll in order", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Chat · full screen" }).click();
  const text = page.getByRole("textbox", { name: "Chat message" });
  const message = "I loose an arrow " + randomUUID().slice(0, 6);
  const formula = "1d20+17";
  const stream = page.locator(".chat-rail-stream");
  const attempts: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    if (request.url().endsWith("/chat/messages")) attempts.push(request.postDataJSON().body);
    if (request.url().endsWith("/dice/roll")) attempts.push(request.postDataJSON().formula);
  });
  await page.context().setOffline(true);
  try {
    await expect(page.getByRole("button", { name: "Outbox · Offline" })).toBeVisible();
    for (const draft of ["Cancel this", message, "/roll " + formula]) {
      await text.fill(draft);
      await text.press("Enter");
      await expect(text).toHaveValue("");
    }
    await page.getByRole("button", { name: "Outbox · 3 queued" }).click();
    const dialog = page.getByRole("dialog", { name: "Table outbox" });
    await expect(dialog.getByText(formula, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Remove queued action 1" }).click();
    await expect(dialog.getByRole("listitem")).toHaveCount(2);
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("phone-outbox.png") });
    await dialog.getByRole("button", { name: "Close outbox" }).click();
    expect(attempts).toEqual([]);
    await expect(stream.getByText(message, { exact: true })).toHaveCount(0);
  } finally { await page.context().setOffline(false); }
  await expect(stream.getByText(message, { exact: true })).toHaveCount(1, { timeout: 15_000 });
  await expect(stream.locator(".chat-roll-card").filter({ hasText: formula })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Outbox ·/ })).toHaveCount(0);
  expect(attempts).toEqual([message, formula]);
  await page.reload();
  await page.getByRole("button", { name: "Chat · full screen" }).click();
  await expect(stream.getByText(message, { exact: true })).toHaveCount(1);
  expect(attempts).toEqual([message, formula]);
});

test("a lost roll response replays the server receipt without a second result", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const keys: string[] = [];
  const results: string[] = [];
  await page.route("**/api/v1/dice/roll", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]!);
    const response = await route.fetch();
    results.push((await response.json()).id);
    if (keys.length === 1) return route.abort("failed");
    await route.fulfill({ response });
  });
  const formula = "1d8+703";
  await page.getByRole("textbox", { name: "Dice formula" }).fill(formula);
  await page.getByRole("button", { name: "Roll dice" }).click();
  await expect.poll(() => results.length, { timeout: 20_000 }).toBe(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  expect(results[0]).toBeTruthy();
  expect(results[0]).toBe(results[1]);
  await expect(page.locator(".chat-roll-card").filter({ hasText: formula })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Outbox ·/ })).toHaveCount(0);
});
