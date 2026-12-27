import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createOwner, invitePlayers, joinDesktopTable, launchDesktop, openDesktopHost, closeDesktopHost, sendChat, startLocalRelay, watchForNote } from "./desktop-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

test("a player joins the desktop relay, recovers a private note and sees shared chat before the host stops at 200% zoom", async ({ page: player }, info) => {
  player.setDefaultTimeout(15_000);
  const root = await mkdtemp(join(tmpdir(), "otte-relay-"));
  const profile = join(root, "host");
  const campaign = "Winter trail";
  const email = "scout@example.test";
  const marker = "My clue " + randomUUID();
  const shared = "The pass is open " + randomUUID();
  const leaks = watchForNote(player, marker);
  const failures: number[] = [];
  player.on("response", (res) => {
    if (res.status() === 429 || res.status() >= 500) failures.push(res.status());
  });

  let relay: Awaited<ReturnType<typeof startLocalRelay>> | undefined;
  try {
    relay = await startLocalRelay(root);
    const { origin } = relay;
    const app = await launchDesktop(profile, { localRelay: origin });
    try {
      const host = await app.firstWindow();
      host.setDefaultTimeout(15_000);
      await createOwner(host, campaign, "host@example.test", randomUUID());
      await expectCurrentCampaign(host, campaign);
      const window = await app.browserWindow(host);
      const panel = host.getByRole("region", { name: "Desktop host" });
      const launcher = host.getByRole("button", { name: "Desktop host", exact: true });
      const share = panel.getByRole("button", { name: "Share", exact: true });
      const stop = panel.getByRole("button", { name: "Stop", exact: true });
      const copy = panel.getByRole("button", { name: "Copy", exact: true });
      await host.getByRole("button", { name: "Live Table", exact: true }).click();
      await openDesktopHost(host);
      await expect(share).toBeVisible();
      await expect(copy).toBeDisabled();
      await closeDesktopHost(host);
      await invitePlayers(host, [email]);
      await selectInspectorPanel(host, "Chat");

      await window.evaluate((win) => win.setContentSize(1024, 768));
      await openDesktopHost(host);
      await expect(share).toBeInViewport();
      await panel.getByRole("button", { name: "Show local address" }).click();
      await expect(panel.locator(".desktop-host-url")).toBeVisible();
      await share.press("Enter");
      await expect(stop).toHaveAccessibleDescription(/My notes/);
      await expect(copy).toBeEnabled();
      await expect(copy).toBeFocused();
      await expect(panel.locator(".desktop-host-url")).toHaveCount(0);
      await copy.click();
      const invitation = new URL(await app.evaluate(({ clipboard }) => clipboard.readText()));
      expect(invitation.origin).toBe(origin);
      expect(invitation.pathname).toMatch(/^\/t\/tbl_[\w-]+\/join$/);
      expect(invitation.searchParams.has("invite")).toBe(true);
      await copy.press("Escape");
      await expect(launcher).toBeFocused();

      await player.setViewportSize({ width: 390, height: 844 });
      await joinDesktopTable(player, invitation, campaign, email, "Scout");
      await selectInspectorPanel(player, "Journal");
      const book = player.getByRole("dialog", { name: "My notes" });
      const note = book.getByRole("textbox", { name: "Personal note", exact: true });
      await player.getByRole("button", { name: "My notes", exact: true }).click();
      await expect(book).toContainText("This link can expire");
      await note.fill(marker + " entry");
      await book.getByRole("button", { name: "Add note", exact: true }).click();
      await note.fill(marker);
      await expect(book).toContainText("Draft saved on this device");
      await book.getByRole("button", { name: "Files and storage" }).click();
      await expect(book).toContainText("before the host stops sharing");
      await expect(book.getByRole("checkbox", { name: "Open My notes offline" })).toHaveCount(0);
      await book.getByRole("button", { name: "Close my notes" }).click();
      await selectInspectorPanel(player, "Chat");
      // Routing disables the browser HTTP cache. Start in chat with a fresh
      // page and don't open the notebook again until sharing has stopped.
      await player.route("**/*", route => route.continue());
      await player.reload();
      await expectCurrentCampaign(player, campaign);
      await selectInspectorPanel(player, "Chat");
      await sendChat(player, shared);
      await expect(player.getByLabel("Chat messages")).toContainText(shared);
      await expect(host.getByLabel("Chat messages")).toContainText(shared);
      expect(leaks).toEqual([]);
      expect(failures).toEqual([]);

      await window.evaluate((win) => win.webContents.setZoomFactor(2));
      await expect.poll(() => host.evaluate(() => innerWidth)).toBeLessThanOrEqual(520);
      await openDesktopHost(host);
      await panel.getByRole("button", { name: "Show table address" }).click();
      await expect(panel.locator(".desktop-host-url")).toBeVisible();
      await stop.scrollIntoViewIfNeeded();
      await expect(stop).toBeInViewport({ ratio: 1 });
      const lateScripts: string[] = [];
      player.on("request", request => {
        if (request.resourceType() === "script") lateScripts.push(new URL(request.url()).pathname);
      });
      await stop.click();
      await expect(share).toBeEnabled();
      await expect(copy).toBeDisabled();
      await expect(panel.locator(".desktop-host-url")).toHaveCount(0);
      const slug = invitation.pathname.split("/")[2];
      await expect.poll(async () => {
        const status = await fetch(origin + "/v1/tables/" + slug + "/status");
        return (await status.json() as { hostConnected: boolean }).hostConnected;
      }).toBe(false);

      // The old link cannot reload the app. Work in the original tab can
      // still be downloaded without a request to the host.
      const previousLink = await player.context().newPage();
      await previousLink.setViewportSize({ width: 360, height: 640 });
      const offline = await previousLink.goto(invitation.href);
      expect(offline?.status()).toBe(503);
      await expect(previousLink.getByRole("heading", { name: "The host is offline" })).toBeVisible();
      await expect(previousLink.getByRole("main")).toContainText("My notes → Files");
      expect(await previousLink.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (process.env.OTTE_E2E_EVIDENCE === "true") await previousLink.screenshot({ path: info.outputPath("stopped-share.png") });
      await previousLink.close();
      await selectInspectorPanel(player, "Journal");
      await player.getByRole("button", { name: "My notes", exact: true }).click();
      await expect(note).toHaveValue(marker);
      await book.getByRole("button", { name: "Files and storage" }).click();
      const download = async (name: string) => {
        const wait = player.waitForEvent("download");
        await book.getByRole("button", { name, exact: true }).click();
        return readFile(await (await wait).path(), "utf8");
      };
      expect(await download("Save draft file")).toBe(marker);
      expect(await download("Save backup")).toContain(marker + " entry");
      expect(lateScripts).toEqual([]);
      expect(leaks).toEqual([]);
    } finally {
      await app.close();
    }
    const db = await readFile(join(profile, "data", "opentabletop.sqlite"));
    expect(db.includes(shared)).toBe(true);
    expect(db.includes(marker)).toBe(false);
  } finally {
    try { await relay?.stop(); }
    finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }); }
  }
});

test("relay Copy uses a newer invitation without restarting and drops it after revocation", async () => {
  const root = await mkdtemp(join(tmpdir(), "otte-current-invite-"));
  let relay: Awaited<ReturnType<typeof startLocalRelay>> | undefined;
  try {
    relay = await startLocalRelay(root);
    const app = await launchDesktop(join(root, "host"), { localRelay: relay.origin });
    try {
      const host = await app.firstWindow();
      await createOwner(host, "Winter pass", "gm@example.test", randomUUID());
      await expectCurrentCampaign(host, "Winter pass");
      const [original] = await invitePlayers(host, ["first@example.test"]);
      const panel = host.getByRole("region", { name: "Desktop host" });
      await openDesktopHost(host);
      await panel.getByRole("button", { name: "Share", exact: true }).click();
      const copy = panel.getByRole("button", { name: "Copy", exact: true });
      await expect(copy).toBeEnabled();
      await panel.getByRole("button", { name: "Show table address" }).click();
      const address = await panel.locator(".desktop-host-url").innerText();
      expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/t\/tbl_[\w-]+$/);
      const copied = async () => {
        await copy.click();
        return app.evaluate(({ clipboard }) => clipboard.readText());
      };
      expect(await copied()).toBe(address + "/join?invite=" + original);
      await closeDesktopHost(host);
      await host.getByRole("button", { name: "Manage", exact: true }).click();
      const people = host.getByRole("region", { name: "Manage workspace panel" });
      await people.getByRole("button", { name: /^People\b/ }).click();
      await people.getByRole("textbox", { name: "Invite email", exact: true }).fill("second@example.test");
      await people.getByRole("button", { name: "Create invite link" }).click();
      const token = people.getByRole("textbox", { name: "Invite token", exact: true });
      await expect(token).not.toHaveValue(original!);
      await expect(token).toHaveValue(/^oti_/);
      const latest = await token.inputValue();
      await people.getByRole("button", { name: "Close", exact: true }).click();
      await host.getByRole("button", { name: "Live Table", exact: true }).click();
      await openDesktopHost(host);
      expect(await copied()).toBe(address + "/join?invite=" + latest);
      await expect(panel).not.toContainText("oti_");
      await closeDesktopHost(host);
      await host.getByRole("button", { name: "Manage", exact: true }).click();
      await people.getByRole("button", { name: /^People\b/ }).click();
      const row = people.locator(".operator-row", { hasText: "second@example.test" });
      await row.getByRole("button", { name: "Revoke invite" }).click();
      await expect(token).toHaveCount(0);
      await people.getByRole("button", { name: "Close", exact: true }).click();
      await host.getByRole("button", { name: "Live Table", exact: true }).click();
      await openDesktopHost(host);
      await expect(copy).toHaveAttribute("title", "Copy table link");
      expect(await copied()).toBe(address);
      await panel.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(copy).toBeDisabled();
    } finally {
      await app.close();
    }
  } finally {
    try { await relay?.stop(); }
    finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }); }
  }
});
