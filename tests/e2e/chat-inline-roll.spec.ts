import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const chatUrl = tableApi + "/chat/messages";
const chatRequest = tableRoute(chatUrl);
const composer = (page: Page) => page.getByRole("textbox", { name: "Chat message", exact: true });
const preview = (page: Page) => page.locator(".chat-inline-preview");
const result = (page: Page, text: string) => page.locator(".chat-roll-card").filter({
  has: page.locator(".chat-inline-result").filter({ hasText: text }),
});

test("rolls only on confirmation and keeps one verifiable result through private and offline sends", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce", hasTouch: true });
  const player = await phone.newPage();
  const posts: ChatMessage[] = [];
  const send = async (seat: Page, action: () => Promise<unknown>, confirmed = true) => {
    const pending = seat.waitForResponse((res) => chatRequest(res.url()) && res.request().method() === "POST");
    await action();
    const response = await pending;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON().inlineRoll).toBe(confirmed || undefined);
    const current = await response.json() as ChatMessage;
    posts.push(current);
    if (confirmed) {
      expect(current.rollId).toBeTruthy();
      expect(current.body).not.toContain("[[");
      expect(current.inlineRollAt).toEqual(expect.any(Number));
    }
    return current;
  };
  const name = "Beacon " + randomUUID().slice(0, 6);
  const text = name + " reveals [[1d6+2]] tracks.";
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await selectInspectorPanel(page, "Chat");
    await player.getByRole("button", { name: "Chat · full screen" }).tap();
    await composer(page).fill("Choose [[d6]] or [[d8]].");
    await expect(preview(page)).toContainText("Enclose one roll");
    await expect(preview(page).getByRole("button")).toHaveCount(0);
    await composer(page).fill(text);
    const literal = await send(page, () => composer(page).press("Enter"), false);
    expect(literal.body).toBe(text);
    expect(literal.rollId).toBeUndefined();
    await expect(player.locator(".chat-rail-stream")).toContainText(text);

    // The other seat can see the literal before the sender finishes refreshing.
    // Wait for the draft to clear before entering the same text again.
    await expect(composer(page)).toHaveValue("");
    await composer(page).fill(text);
    await expect(preview(page)).toContainText("1d6+2 · Everyone");
    await expect(preview(page).getByRole("button", { name: "Roll and send" })).toBeEnabled();
    await capture(page, info, "inline-preview");
    const shared = await send(page, () => composer(page).press("Control+Enter"));
    for (const seat of [player, page]) {
      await expect(result(seat, name).locator(".chat-inline-result")).toHaveText(shared.body, { timeout: 15_000 });
    }
    const proof = result(player, name);
    await proof.locator(".chat-roll-summary").tap();
    await proof.getByRole("button", { name: "Replay recorded roll" }).tap();
    await expect(proof).toContainText("Replay matched total");
    await capture(player, info, "inline-replay-phone");
    await proof.locator(".chat-roll-summary").tap();

    const secret = name + " guards";
    await composer(page).fill("/gm " + secret + " [[1d8]] steps.");
    await expect(preview(page)).toContainText("You and the GMs");
    const note = await send(page, () => preview(page).getByRole("button", { name: "Roll and send" }).click());
    expect(note.visibility).toBe("gm_only");
    await expect(result(page, secret)).toContainText(note.body, { timeout: 15_000 });
    const privateProof = await player.request.get(tableApi + "/campaigns/camp_demo/rolls/" + note.rollId + "/verify");
    expect(privateProof.status()).toBe(404);

    const whisper = name + " lasts";
    // The normal response cache skips text containing a code parameter.
    await composer(player).fill('/w "Demo GM" ' + whisper + " [[2d6]] turns. Map ?code=harbor");
    await expect(preview(player)).toContainText("Whisper to Demo GM");
    await expect(preview(player)).toContainText("Moderators can read");
    await capture(player, info, "inline-whisper-phone");
    await phone.setOffline(true);
    await expect(player.getByRole("button", { name: "Outbox · Offline" })).toBeVisible();
    await preview(player).getByRole("button", { name: "Roll and send" }).tap();
    await player.getByRole("button", { name: "Outbox · 1 queued" }).tap();
    await expect(player.getByRole("dialog", { name: "Table outbox" })).toContainText("Inline roll · Whisper");
    await player.getByRole("button", { name: "Close outbox" }).tap();
    // Deliver the first request to the server but lose the reply during reconnect.
    // The second request must recover this exact whisper and roll from the game.
    const keys: string[] = [];
    let original: ChatMessage | undefined;
    await player.route(chatRequest, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      keys.push(route.request().headers()["idempotency-key"]!);
      if (keys.length > 1) return route.continue();
      const received = await route.fetch();
      expect(received.ok()).toBe(true);
      original = await received.json();
      return route.abort("failed");
    });
    const queued = await send(player, () => phone.setOffline(false));
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    expect(queued).toMatchObject({ visibility: "whisper", recipientUserIds: ["usr_demo_gm"] });
    expect(queued).toEqual(original);
    await expect(player.getByRole("button", { name: /Outbox ·/ })).toHaveCount(0);
    for (const seat of [player, page]) {
      await expect(result(seat, whisper)).toHaveCount(1, { timeout: 15_000 });
      await expect(result(seat, whisper).locator(".chat-inline-result")).toHaveText(queued.body);
    }
    await expect(player.locator(".chat-rail-stream")).not.toContainText(secret);
  } finally {
    await phone.close();
    for (const row of posts.reverse()) {
      await page.request.delete(chatUrl + "/" + row.id, {
        headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: row.updatedAt },
      });
    }
  }
});
