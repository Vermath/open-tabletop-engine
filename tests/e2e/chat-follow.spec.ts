import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, tableSeat, temporaryCampaign } from "./table-seats.js";

test("chat follows the live tail, leaves a reader in history and resumes after a jump", async ({ page }) => {
  test.setTimeout(75_000);
  const records: { id: string; updatedAt: string }[] = [];
  const stream = page.getByRole("region", { name: "Chat messages", exact: true });
  const headers = () => ({ "idempotency-key": "scroll:" + randomUUID() });
  const send = async (body: string) => {
    const response = await page.request.post(tableApi + "/chat/messages", {
      headers: headers(), data: { campaignId: "camp_demo", body, visibility: "public" },
    });
    expect(response.ok(), await response.text()).toBe(true);
    records.push(await response.json());
    const row = stream.locator(".chat-body").filter({ hasText: body });
    await expect(row).toHaveCount(1);
    return row;
  };
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const id = randomUUID().slice(0, 8);
  try {
    await send("A long expedition log " + id + ". " + "The path winds along the river. ".repeat(44).trim());
    const first = await send("Arrival " + id);
    await expect(first).toBeInViewport({ ratio: 0.95 });
    await stream.evaluate((element) => { element.scrollTop = 0; });
    await expect(first).not.toBeInViewport();
    const next = await send("From the lookout " + id);
    await expect(next).not.toBeInViewport();
    await page.getByRole("button", { name: /1 new message - jump to latest/i }).click();
    await expect(next).toBeInViewport({ ratio: 0.95 });
    await expect(await send("Returning home " + id)).toBeInViewport({ ratio: 0.95 });
    await expect(page.getByRole("button", { name: /jump to latest/i })).toHaveCount(0);
  } finally {
    for (const { id, updatedAt } of records) {
      const result = await page.request.delete(tableApi + "/chat/messages/" + id, {
        headers: headers(), params: { expectedUpdatedAt: updatedAt },
      });
      expect(result.ok(), await result.text()).toBe(true);
    }
  }
});

test("a player receives a post made between the first campaign read and the live connection", async ({ page, browser }) => {
  await postDuringOpening(page, browser, "subscribe later");
});

test("a player catches up when a post arrives on the socket during the first read", async ({ page, browser }) => {
  await postDuringOpening(page, browser, "subscribe first");
});

async function postDuringOpening(page: Page, browser: Browser, order: "subscribe first" | "subscribe later") {
  const suffix = randomUUID().slice(0, 8);
  const table = "Camp " + suffix;
  const campaign = await temporaryCampaign(page, table, "dnd-5e-srd");
  const player = await browser.newPage();
  const clue = "The cove is empty " + suffix;
  const secret = "Three hidden guards " + suffix;
  let subscribe!: () => void;
  const held = new Promise<void>((resolve) => { subscribe = resolve; });
  const frames: string[] = [];
  const headers = () => ({ "idempotency-key": randomUUID() });
  try {
    await prepareTableSeat(player, "player");
    const invite = await page.request.post(campaign.url + "/invites", {
      data: { email: "player@example.test", role: "player" }, headers: headers(),
    });
    await expect(invite).toBeOK();
    const { token, invite: invitation } = await invite.json();
    await expect(await player.request.post(tableApi + "/invites/accept", {
      data: { token, expectedUpdatedAt: invitation.updatedAt }, headers: headers(),
    })).toBeOK();

    player.on("websocket", (socket) => {
      if (new URL(socket.url()).pathname !== "/api/v1/realtime") return;
      socket.on("framereceived", ({ payload }) => frames.push(String(payload)));
    });
    if (order === "subscribe later") {
      await player.routeWebSocket(/\/api\/v1\/realtime\?/, async (socket) => {
        await held;
        socket.connectToServer();
      });
    }
    const copies: string[] = [];
    await player.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      copies.push(await response.text());
      if (copies.length === 1) {
        // The first response has already left SQLite. Neither message is in it.
        if (order === "subscribe first") await expect.poll(() => frames.some(frame => frame.includes("presence.snapshot"))).toBe(true);
        for (const [body, visibility] of [[secret, "gm_only"], [clue, "public"]]) {
          await expect(await page.request.post(tableApi + "/chat/messages", {
            data: { campaignId: campaign.id, body, visibility }, headers: headers(),
          })).toBeOK();
        }
        if (order === "subscribe first") await expect.poll(() => frames.some(frame => frame.includes(clue))).toBe(true);
      }
      await route.fulfill({ response });
    });
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, table);
    subscribe();
    await selectInspectorPanel(player, "Chat");
    const chat = player.getByRole("region", { name: "Chat messages", exact: true });
    await expect(chat.locator(".chat-body").filter({ hasText: clue })).toHaveCount(1);
    await expect(chat).not.toContainText(secret);
    expect(copies[0]).not.toContain(clue);
    expect(copies.slice(1).some(snapshot => snapshot.includes(clue))).toBe(true);
    expect(copies.some(snapshot => snapshot.includes(secret))).toBe(false);
    expect(frames.some(frame => frame.includes(secret))).toBe(false);
  } finally {
    subscribe();
    await player.close();
    await campaign.remove();
  }
}
