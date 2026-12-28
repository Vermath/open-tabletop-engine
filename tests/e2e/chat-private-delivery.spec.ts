import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";

test("GM-only messages leave the player's board interactive through the next public event", async ({ browser, page }) => {
  const campaign = await temporaryChat(page, "Quiet table " + randomUUID().slice(0, 8));
  const player = await browser.newPage();
  try {
    await campaign.invitePlayer(player);
    const frames: string[] = [];
    player.on("websocket", (socket) => {
      if (new URL(socket.url()).pathname === "/api/v1/realtime") {
        socket.on("framereceived", ({ payload }) => frames.push(String(payload)));
      }
    });
    await campaign.openPanel(player, "Chat");
    const chat = player.getByRole("region", { name: "Chat", exact: true });
    const first = "Table open " + randomUUID();
    await campaign.post(first);
    await expect(chat.getByText(first, { exact: true })).toBeVisible();

    const snapshots: string[] = [];
    player.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/snapshot")) snapshots.push(path);
    });
    const transitions = await player.locator("main.shell").evaluateHandle((shell) => {
      let count = 0;
      const observer = new MutationObserver((records) => { count += records.length; });
      observer.observe(shell, { attributes: true, attributeFilter: ["inert"] });
      return () => { observer.disconnect(); return count; };
    });
    const secret = "Private clue " + randomUUID();
    await campaign.post(secret, "gm_only");
    await campaign.post(secret + " again", "gm_only");
    const next = "Your turn " + randomUUID();
    await campaign.post(next);
    await expect(chat.getByText(next, { exact: true })).toBeVisible();
    await expect(chat).not.toContainText(secret);
    expect(frames.join("")).toContain(next);
    expect(frames.join("")).not.toContain(secret);
    expect(snapshots).toEqual([]);
    expect(await transitions.evaluate((finish) => finish())).toBe(0);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
  } finally {
    await player.close();
    await campaign.remove();
  }
});
