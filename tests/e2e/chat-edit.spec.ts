import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat, watchForSentText } from "./table-seats.js";

const chat = tableApi + "/chat/messages";
const headers = () => ({ "idempotency-key": randomUUID() });

test("a whisper edit survives a delayed save, a competing tab and a failed retry without sending the composer", async ({ page, context }, info) => {
  test.setTimeout(100_000);
  const nonce = randomUUID().slice(0, 8);
  const publicDraft = "Still composing " + nonce;
  const sent = watchForSentText(page, publicDraft);
  const size = { width: 1366, height: 850 };
  await page.setViewportSize(size);
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const other = await context.newPage();
  await other.setViewportSize(size);
  await other.goto("/");
  await expectEmberTable(other);
  await other.getByRole("button", { name: "Live Table", exact: true }).click();
  await selectInspectorPanel(other, "Chat");

  const audience = { visibility: "whisper", recipientUserIds: ["usr_demo_player"] };
  const created = await page.request.post(chat, { headers: headers(), data: {
    campaignId: "camp_demo", body: "The lamp " + nonce, ...audience,
  } });
  expect(created.ok(), await created.text()).toBe(true);
  let saved = await created.json() as ChatMessage;
  const endpoint = chat + "/" + saved.id;
  const matches = tableRoute(endpoint);
  const row = (tab: Page) => tab.locator('[id="campaign-search-chat-' + encodeURIComponent(saved.id) + '"]');
  const start = (tab: Page) => row(tab).getByRole("button", { name: /^Edit message from / }).click();
  const editor = (tab: Page) => row(tab).getByRole("textbox", { name: "Edited chat message" });
  const save = (tab: Page) => row(tab).getByRole("button", { name: "Save", exact: true });
  const composer = page.getByRole("textbox", { name: "Chat message", exact: true });
  const status = row(page).getByRole("form", { name: "Edit chat message" }).getByRole("status");
  async function commit(tab: Page, body: string) {
    const pending = tab.waitForResponse((response) => matches(response.url()) && response.request().method() === "PATCH");
    await save(tab).click();
    const response = await pending;
    expect(response.ok(), await response.text()).toBe(true);
    const expectedUpdatedAt = saved.updatedAt;
    saved = await response.json() as ChatMessage;
    expect(response.request().postDataJSON()).toEqual({ body, expectedUpdatedAt });
    expect(saved).toMatchObject({ ...audience, body });
    await expect(editor(tab)).toHaveCount(0);
    await expect(row(tab).locator(".chat-body")).toHaveText(body);
  }

  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const attempts: string[] = [];
  let dropNext = false;
  try {
    await page.route(matches, async (route) => {
      const request = route.request();
      if (request.method() !== "PATCH") return route.continue();
      attempts.push(request.headers()["idempotency-key"]!);
      if (attempts.length === 1) {
        // Let the real write reach both tabs before delivering the HTTP acknowledgement.
        const response = await route.fetch();
        expect(response.ok(), await response.text()).toBe(true);
        saved = await response.json() as ChatMessage;
        await hold;
        return route.fulfill({ response });
      }
      if (dropNext) {
        dropNext = false;
        return route.abort("failed");
      }
      return route.continue();
    });
    await composer.fill(publicDraft);
    await composer.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await composer.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    await expect(composer).toHaveValue(publicDraft);
    await start(page);
    const first = "عند الطاحونة · Cafe\u0301 " + nonce;
    const extra = first + " after dark";
    await editor(page).fill(first);
    await editor(page).dispatchEvent("keydown", { key: "Escape", isComposing: true });
    await expect(editor(page)).toHaveValue(first);
    await expect(editor(page)).toHaveCSS("direction", "rtl");
    await save(page).click();
    await expect(row(other).locator(".chat-body")).toHaveText(first, { timeout: 15_000 });
    await expect(save(page)).toBeDisabled();
    await expect(row(page).getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await editor(page).fill(extra);
    await editor(page).press("Escape");
    await expect(editor(page)).toHaveValue(extra);
    release();
    await expect(status).toContainText("still unsaved");
    await expect(editor(page)).toHaveValue(extra);
    await expect(composer).toHaveValue(publicDraft);
    expect(attempts).toHaveLength(1);
    await commit(page, extra);

    await expect(row(other).locator(".chat-body")).toHaveText(extra);
    await expect(row(other).locator(".chat-body")).toHaveCSS("direction", "rtl");
    await page.getByRole("button", { name: "Chat log", exact: true }).click();
    const log = page.getByRole("dialog", { name: "Chat log" });
    await log.getByRole("searchbox").fill("Café " + nonce);
    await expect(log.locator(".chat-log-snippet")).toHaveText(extra);
    await expect(log.locator(".chat-log-snippet")).toHaveCSS("direction", "rtl");
    await log.getByRole("button", { name: "Close chat log" }).click();
    await start(page);
    const mine = "Use the cellar " + nonce;
    await editor(page).fill(mine);
    await start(other);
    const theirs = "Use the bridge " + nonce;
    await editor(other).fill(theirs);
    await commit(other, theirs);
    await expect(status).toContainText("This message changed");
    await expect(row(page).locator(".chat-body")).toHaveText(theirs);
    await expect(editor(page)).toHaveValue(mine);
    await expect(save(page)).toBeDisabled();
    await capture(page, info, "chat-edit-review");
    await row(page).getByRole("button", { name: "Keep my text" }).click();
    await expect(save(page)).toBeEnabled();
    await expect(editor(page)).toHaveValue(mine);
    expect(attempts).toHaveLength(2);

    dropNext = true;
    await save(page).click();
    await expect(status).toContainText("Save failed");
    await expect(editor(page)).toHaveValue(mine);
    await expect(row(other).locator(".chat-body")).toHaveText(theirs);
    expect(await page.evaluate((text) => JSON.stringify([localStorage, sessionStorage]).includes(text), mine)).toBe(false);
    await commit(page, mine);
    expect(attempts).toHaveLength(4);
    expect(attempts[2]).toBeTruthy();
    expect(attempts[3]).toBe(attempts[2]);
    await expect(row(other).locator(".chat-body")).toHaveText(mine);
    await expect(composer).toHaveValue(publicDraft);
    expect(sent).toEqual([]);
  } finally {
    release();
    await other.close();
    const removed = await page.request.delete(endpoint, { headers: headers(), params: { expectedUpdatedAt: saved.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
