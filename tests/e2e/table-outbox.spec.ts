import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, expectEmberTable, tableSeat } from "./table-seats.js";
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

test("a phone player can remove an offline draft and deliver a message and attack roll in order", async ({ page: gm, browser }, info) => {
  test.setTimeout(90_000);
  const name = "Phone outbox " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, name);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await campaign.invitePlayer(page);
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await expect(page.getByRole("button", { name: "Chat · full screen" })).toBeVisible();
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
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
      // Chat has never been opened. A lost connection must not strand the outbox.
      await page.getByRole("button", { name: "Chat · full screen" }).click();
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
  } finally {
    await page.close();
    await campaign.remove();
  }
});

test("a lost roll response replays the server receipt without a second result", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const campaign = await temporaryChat(page, "Roll receipt " + randomUUID().slice(0, 8));
  try {
    await campaign.openPanel(page, "Chat");
    // A service worker can handle the request before page.route sees it.
    // Lose only the first acknowledgement, after the real API committed the roll.
    const replies = await page.evaluateHandle(() => {
      const receipts: { key: string | null; id: string }[] = [];
      const send = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await send(...args);
        if (args[1]?.method === "POST" && response.url.endsWith("/dice/roll")) {
          const key = new Headers(args[1].headers).get("idempotency-key");
          const { id } = await response.clone().json();
          receipts.push({ key, id });
          if (receipts.length === 1) throw new TypeError("Failed to fetch");
        }
        return response;
      };
      return receipts;
    });
    const formula = "1d8+703";
    await page.getByRole("textbox", { name: "Dice formula" }).fill(formula);
    await page.getByRole("button", { name: "Roll dice" }).click();
    await expect.poll(() => replies.evaluate(rows => rows.length), { timeout: 20_000 }).toBe(2);
    const [first, retry] = await replies.jsonValue();
    expect(first?.key).toBeTruthy();
    expect(first?.id).toBeTruthy();
    expect(retry).toEqual(first);
    await expect(page.locator(".chat-roll-card").filter({ hasText: formula })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Outbox ·/ })).toHaveCount(0);
    expect(await replies.jsonValue()).toHaveLength(2);
  } finally {
    await campaign.remove();
  }
});

test("reloading during an online inline send leaves one reviewable receipt and no duplicate draft or roll", async ({ page, browser }) => {
  test.setTimeout(75_000);
  const name = "Beacon " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(page, name);
  const player = await browser.newPage({ reducedMotion: "reduce" });
  try {
    await campaign.invitePlayer(player);
    await campaign.openPanel(player, "Chat");
    const keys: string[] = [];
    player.on("request", request => {
      if (request.method() === "POST" && request.url().endsWith("/chat/messages")) keys.push(request.headers()["idempotency-key"]!);
    });
    const sent = () => player.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/chat/messages"));
    // Deliver the real write and its live echo. Withhold only the sender's
    // acknowledgement until this document is replaced, without a fetch error.
    await player.evaluate(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await fetch(...args);
        if (args[1]?.method === "POST" && response.url.endsWith("/chat/messages")) {
          // Finish the browser's read so the test can verify the host's
          // message and roll. Hold the result back from the app only.
          await response.arrayBuffer();
          return new Promise<Response>(() => {});
        }
        return response;
      };
    });
    const input = player.getByRole("textbox", { name: "Chat message" });
    const text = "I see [[1d6]] lights.";
    await input.fill(text);
    const [first] = await Promise.all([sent(), input.press("Control+Enter")]);
    expect(first.ok()).toBe(true);
    const post = await first.json();
    expect(post.rollId).toBeTruthy();
    const result = player.locator(".chat-inline-result").filter({ hasText: post.body });
    await expect(result).toHaveCount(1);
    await expect(input).toHaveValue(text);

    await player.reload();
    await expectCurrentCampaign(player, name);
    await selectInspectorPanel(player, "Chat");
    await expect(input).toHaveValue("");
    await player.getByRole("button", { name: "Outbox · Needs review" }).click();
    const dialog = player.getByRole("dialog", { name: "Table outbox" });
    await expect(dialog).toContainText("Inline roll · Everyone");
    await expect(dialog).toContainText(text);
    expect(keys).toHaveLength(1);
    const [retry] = await Promise.all([sent(), dialog.getByRole("button", { name: "Retry first action" }).click()]);
    expect(retry.ok()).toBe(true);
    expect(await retry.json()).toMatchObject({ id: post.id, rollId: post.rollId, body: post.body });
    await expect(dialog).toHaveCount(0);
    await expect(result).toHaveCount(1);
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
  } finally {
    await player.close();
    await campaign.remove();
  }
});
