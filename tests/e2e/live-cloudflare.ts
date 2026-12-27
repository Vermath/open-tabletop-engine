// Explicit live check only. No user profile, stored credentials, screenshots or traces.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { createOwner, joinDesktopTable, launchDesktop, openDesktopHost, closeDesktopHost, sendChat } from "./desktop-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

let stage = "launching the desktop and browser";
const start = (message: string) => console.log("Cloudflare live test • " + (stage = message));

async function check() {
  const profile = await mkdtemp(join(tmpdir(), "otte-live-test-"));
  let app: Awaited<ReturnType<typeof launchDesktop>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    app = await launchDesktop(profile);
    browser = await chromium.launch();
    const host = await app.firstWindow();
    host.setDefaultTimeout(20_000);
    const campaign = "Temporary lighthouse";
    await createOwner(host, campaign, "host@example.test", randomUUID());
    await expectCurrentCampaign(host, campaign);
    await host.getByRole("button", { name: "Live Table", exact: true }).click();
    const panel = await openDesktopHost(host);
    await panel.getByRole("combobox", { name: "Share via" }).selectOption("cloudflare");
    start("installing the verified connector");
    await panel.getByRole("button", { name: /^Install cloudflared/ }).click();
    const share = panel.getByRole("button", { name: "Share", exact: true });
    await expect(share).toBeEnabled({ timeout: 190_000 });

    start("requesting a temporary HTTPS address");
    await share.click();
    const show = panel.getByRole("button", { name: "Show table address" });
    const alert = panel.getByRole("alert");
    await show.or(alert).first().waitFor({ timeout: 60_000 });
    if (await alert.isVisible()) {
      if ((await alert.innerText()).includes("7844")) start("establishing the edge connection on port 7844");
      throw new Error();
    }
    await show.click();
    const base = await panel.locator(".desktop-host-url").innerText();
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/t\/tbl_[\w-]+$/.test(base)) throw new Error();

    start("checking the published route and the unshared root");
    const guest = await browser.newPage();
    guest.setDefaultTimeout(30_000);
    const request = guest.request;
    const ping = () => request.get(base + "/join?probe=" + randomUUID(), { timeout: 6000, maxRedirects: 0 });
    let status = 0;
    await expect.poll(async () => {
      const response = await ping().catch(() => undefined);
      status = response?.status() ?? 0;
      return status === 200 && (await response!.text()).includes(new URL(base).pathname + "/assets/");
    }, { timeout: 45_000, intervals: [1000, 2000, 4000] }).toBe(true).catch(() => {
      stage += status ? " (HTTP " + status + ")" : " (no HTTPS response)";
      throw new Error();
    });
    expect((await request.get(new URL(base).origin, { timeout: 8000, maxRedirects: 0 })).status()).toBe(404);

    start("creating a one-time player invite");
    await closeDesktopHost(host);
    await host.getByRole("button", { name: "Manage", exact: true }).click();
    const people = host.getByRole("region", { name: "Manage workspace panel" });
    await people.getByRole("button", { name: /^People\b/ }).click();
    const email = "scout@example.test";
    await people.getByRole("textbox", { name: "Invite email", exact: true }).fill(email);
    await people.getByRole("button", { name: "Create invite link" }).click();
    const field = people.getByRole("textbox", { name: "Invite link", exact: true });
    await expect(field).toHaveValue(/\/join\?invite=oti_/);
    const invitation = new URL(await field.inputValue());
    if (!invitation.href.startsWith(base + "/join?invite=")) throw new Error();
    await people.getByRole("button", { name: "Close", exact: true }).click();
    await host.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectInspectorPanel(host, "Chat");

    start("joining through the public link in a clean Chromium profile");
    let frames = 0;
    guest.on("websocket", socket => {
      if (socket.url().startsWith(base.replace("https:", "wss:") + "/api/v1/realtime")) {
        socket.on("framereceived", () => frames++);
      }
    });
    await joinDesktopTable(guest, invitation, campaign, email, "Scout");
    start("checking authenticated WebSocket traffic and chat in both directions");
    await selectInspectorPanel(guest, "Chat");
    const greeting = "Beacon " + randomUUID();
    await sendChat(guest, greeting);
    await expect(host.getByLabel("Chat messages")).toContainText(greeting, { timeout: 20_000 });
    const response = "Received " + randomUUID();
    await sendChat(host, response);
    await expect(guest.getByLabel("Chat messages")).toContainText(response, { timeout: 20_000 });
    expect(frames).toBeGreaterThan(0);

    start("stopping the tunnel and checking the old route");
    await openDesktopHost(host);
    await panel.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(share).toBeEnabled();
    await expect(panel.getByRole("button", { name: "Copy", exact: true })).toBeDisabled();
    await expect.poll(async () => (await ping().catch(() => undefined))?.ok() ?? false, { timeout: 20_000 }).toBe(false);
  } finally {
    try { await app?.close(); }
    finally {
      try { await browser?.close(); }
      finally { await rm(profile, { recursive: true, force: true }); }
    }
  }
}

try {
  await check();
  console.log("Cloudflare live test passed. Temporary desktop and client closed.");
} catch {
  // Playwright error details can include the invite, the public URL and the test password.
  console.error("Cloudflare live test failed while " + stage + ".");
  process.exitCode = 1;
}
