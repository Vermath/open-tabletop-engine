import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { createOwner, invitePlayers, joinDesktopTable, launchDesktop, openDesktopHost, closeDesktopHost, sendChat, startLocalRelay, watchForNote } from "./desktop-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

async function openNotebook(page: Page) {
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", { name: "My notes", exact: true }).click();
  return page.getByRole("dialog", { name: "My notes" });
}

async function chatRound(table: Page[], cue: string) {
  await Promise.all(table.map(page => expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected")));
  // Listen first. A refresh after sending a player's own message can mask a broken socket.
  await sendChat(table[0]!, cue);
  const chats = table.map(page => page.getByLabel("Chat messages", { exact: true }));
  await Promise.all(chats.map(chat => expect(chat).toContainText(cue)));

  const lines = table.map((_, index) => "Scout " + index + " heard " + cue);
  await Promise.all(table.map((page, index) => sendChat(page, lines[index]!)));
  await Promise.all(chats.map((chat, index) => expect.poll(async () => {
    const log = await chat.textContent();
    return lines.filter(line => !log?.includes(line));
  }, { message: "Missing public lines at seat " + index }).toEqual([])));
  return [cue, ...lines];
}

test("five players on one relay address reload their private drafts and hear each other live", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const root = await mkdtemp(join(tmpdir(), "otte-household-"));
  const profile = join(root, "host");
  const campaign = "Winter league";
  const marker = "personal-" + randomUUID();
  const players: Page[] = [];
  const failures: number[] = [];
  const traffic = { files: 0, api: 0, other: 0, sockets: 0, binaryFrames: 0 };
  const messages: string[] = [];
  let relay: Awaited<ReturnType<typeof startLocalRelay>> | undefined;
  try {
    relay = await startLocalRelay(root);
    const { origin } = relay;
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({
        viewport: i % 2 ? { width: 390, height: 844 } : { width: 1330, height: 850 },
        reducedMotion: "reduce"
      });
      players.push(page);
      page.on("response", response => {
        const path = new URL(response.url()).pathname;
        if (path.includes("/api/")) traffic.api++;
        else if (path.includes("/assets/")) traffic.files++;
        else traffic.other++;
        if (response.status() === 429 || response.status() >= 500) failures.push(response.status());
      });
      page.on("websocket", socket => {
        traffic.sockets++;
        socket.on("framereceived", ({ payload }) => {
          if (typeof payload !== "string") traffic.binaryFrames++;
        });
      });
    }
    const leaks = players.map(page => watchForNote(page, marker));
    const app = await launchDesktop(profile, { localRelay: origin });
    try {
      const host = await app.firstWindow();
      await createOwner(host, campaign, "winter-lead@example.test", randomUUID());
      await expectCurrentCampaign(host, campaign);
      const emails = players.map((_, index) => "scout-" + index + "@example.test");
      const invitations = await invitePlayers(host, emails);
      await selectInspectorPanel(host, "Chat");
      const panel = await openDesktopHost(host);
      await panel.getByRole("button", { name: "Share", exact: true }).click();
      await expect(panel.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
      await panel.getByRole("button", { name: "Show table address" }).click();
      const address = new URL(await panel.locator(".desktop-host-url").innerText());
      await closeDesktopHost(host);
      expect(address.origin).toBe(origin);
      await Promise.all(players.map(async (page, i) => {
        const url = new URL(address.href + "/join");
        url.searchParams.set("invite", invitations[i]!);
        await joinDesktopTable(page, url, campaign, emails[i]!, "Scout " + i);
        await selectInspectorPanel(page, "Chat");
      }));
      const table = [host, ...players];
      messages.push(...await chatRound(table, "🎲 Éclaireurs " + randomUUID()));
      await Promise.all(players.map(async (page, i) => {
        const book = await openNotebook(page);
        await book.getByRole("textbox", { name: "Personal note", exact: true }).fill(marker + i);
        await expect(book).toContainText("Draft saved on this device");
      }));
      await Promise.all(players.map(async (page, i) => {
        await page.reload();
        await expectCurrentCampaign(page, campaign);
        const book = await openNotebook(page);
        await expect(book.getByRole("textbox", { name: "Personal note", exact: true })).toHaveValue(marker + i);
        await book.getByRole("button", { name: "Close my notes" }).click();
        await selectInspectorPanel(page, "Chat");
      }));
      messages.push(...await chatRound(table, "⚔️ Entrée " + randomUUID()));
      await openDesktopHost(host);
      await panel.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(panel.getByRole("button", { name: "Share", exact: true })).toBeEnabled();
    } finally {
      await app.close();
    }
    const db = await readFile(join(profile, "data", "opentabletop.sqlite"));
    expect(db.includes(marker)).toBe(false);
    expect(messages.filter(text => !db.includes(text))).toEqual([]);
    expect(leaks.flat()).toEqual([]);
    expect(failures).toEqual([]);
    expect(traffic.binaryFrames).toBe(0);
    await writeFile(info.outputPath("household.json"), JSON.stringify({
      players: players.length, restoredDrafts: players.length, publicMessages: messages.length,
      seatsPerMessage: players.length + 1, privateWritesToHost: 0, failures, traffic
    }, null, 2));
  } finally {
    try {
      await Promise.allSettled(players.map(page => page.close()));
      await relay?.stop();
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  }
});
