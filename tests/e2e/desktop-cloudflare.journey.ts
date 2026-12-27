import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launchDesktop, openDesktopHost, closeDesktopHost } from "./desktop-fixtures.js";
import { createFirstOwner } from "./first-owner.js";
import { expectCurrentCampaign } from "./table-seats.js";

const evidence = process.env.OTTE_E2E_EVIDENCE === "true";
const campaign = "The Ember Vault";
const owner = { campaign, name: "Game Master", email: "owner@example.test", vault: true };

test("the desktop offers a separate Cloudflare install step without downloading or publishing", async ({}, info) => {
  const profile = await mkdtemp(join(tmpdir(), "otte-cloudflare-setup-"));
  const app = await launchDesktop(profile, { scale: evidence ? 2 : undefined });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    if (evidence) await (await app.browserWindow(page)).evaluate(win => win.setContentSize(1440, 900));
    await createFirstOwner(page, { ...owner, password: randomUUID() });
    await expectCurrentCampaign(page, campaign);
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    const panel = await openDesktopHost(page);
    const method = panel.getByRole("combobox", { name: "Share via" });
    await expect(method).toHaveValue("relay");
    await method.selectOption("cloudflare");
    await expect(panel.getByRole("button", { name: /^Install cloudflared/ })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Share", exact: true })).toHaveCount(0);
    await expect(panel).toContainText("Each session gets a new link");
    await expect(panel).toContainText("Share makes your sign-in page public");
    const dialog = page.getByRole("dialog", { name: "Desktop hosting" });
    for (const [width, height] of [[1024, 720], [1280, 720], [1920, 1080], [1440, 900]] as const) {
      await (await app.browserWindow(page)).evaluate((window, size) => window.setContentSize(...size), [width, height] as [number, number]);
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
      await expect(panel.getByRole("button", { name: /^Install cloudflared/ })).toBeInViewport({ ratio: 1 });
      await expect(method).toHaveValue("cloudflare");
      expect(await dialog.evaluate(node => node.clientWidth >= 440 && node.scrollWidth === node.clientWidth)).toBe(true);
      await closeDesktopHost(page);
      await openDesktopHost(page);
      await expect(method).toHaveValue("cloudflare");
    }
    if (evidence) {
      await page.mouse.move(500, 250);
      await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath("setup.png"), animations: "disabled" });
    }
    await method.selectOption("relay");
    await expect(panel.getByRole("button", { name: "Share", exact: true })).toBeEnabled();
    await closeDesktopHost(page);

    const agentButton = page.getByRole("button", { name: "AI Agent", exact: true });
    if (!await agentButton.isVisible()) await page.getByRole("button", { name: "Tools", exact: true }).click();
    await agentButton.click();
    const agent = page.getByRole("complementary", { name: "AI Agent" });
    await expect(agent).toBeVisible();
    await openDesktopHost(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(agent).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(agent).toBeHidden();
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});

// The connector runs entirely on loopback. No external address is resolved or opened.
function fetchGate(local: string, published: URL, options: { data?: unknown; cookie?: string } = {}) {
  const { data, cookie } = options;
  return new Promise<{ body: string; cookie?: string; status?: number }>((resolve, reject) => {
    const req = request(local, {
      path: published.pathname + published.search, method: data ? "POST" : "GET",
      headers: {
        host: published.host, origin: published.origin,
        ...(cookie ? { cookie } : {}),
        ...(data ? { "content-type": "application/json", "idempotency-key": randomUUID() } : {})
      }
    }, res => {
      let body = "";
      res.setEncoding("utf8").on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({ body, status: res.statusCode, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] }));
    });
    req.on("error", reject);
    req.end(data && JSON.stringify(data));
  });
}

test("Cloudflare sharing copies a new invitation after connecting and releases the gate on Stop", async ({}, info) => {
  test.skip(process.platform === "win32", "The local connector fixture is a POSIX executable.");
  const profile = await mkdtemp(join(tmpdir(), "otte-cloudflare-test-"));
  const fixture = join(profile, "local-connector");
  const address = join(profile, "test-loopback");
  await writeFile(fixture, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.join(" ") !== "tunnel --config= --no-autoupdate --grace-period 0s --metrics 127.0.0.1:0 --url " + args.at(-1)) process.exit(1);
require("node:fs").writeFileSync(${JSON.stringify(address)}, args.at(-1));
const server = require("node:http").createServer((req,res) => {
  res.writeHead(req.url === "/ready" ? 200 : 404).end();
}).listen(0, "127.0.0.1", () => {
  console.error("INF | https://test-emulated-host.trycloudflare.com |");
  console.error("INF Starting metrics server on 127.0.0.1:" + server.address().port + "/metrics");
});
`, { mode: 0o700 });
  const app = await launchDesktop(profile, { cloudflared: fixture, scale: evidence ? 2 : undefined });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    if (evidence) await (await app.browserWindow(page)).evaluate(win => win.setContentSize(1440, 900));
    await createFirstOwner(page, { ...owner, password: randomUUID() });
    await expectCurrentCampaign(page, campaign);
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    const panel = await openDesktopHost(page);
    const method = panel.getByRole("combobox", { name: "Share via" });
    await method.selectOption("cloudflare");
    const share = panel.getByRole("button", { name: "Share", exact: true });
    await expect(share).toBeEnabled();
    if (evidence) {
      await page.mouse.move(500, 250);
      await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath("ready.png"), animations: "disabled" });
    }
    await share.press("Enter");
    const copy = panel.getByRole("button", { name: "Copy", exact: true });
    await expect(copy).toBeFocused();
    await expect(panel).toContainText("This link expires when you stop");
    await expect(panel.getByRole("button", { name: "Replace link" })).toHaveCount(0);
    await expect(panel).toContainText("Your sign-in page is public");
    await expect(panel.locator(".desktop-host-url")).toHaveCount(0);
    await panel.getByRole("button", { name: "Show table address" }).click();
    await expect(panel.locator(".desktop-host-url")).toContainText("test-emulated-host");
    await closeDesktopHost(page);
    await expect(page.getByRole("button", { name: "Desktop host", exact: true })).toHaveAttribute("data-sharing", "true");
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    const people = page.getByRole("region", { name: "Manage workspace panel" });
    await people.getByRole("button", { name: /^People\b/ }).click();
    await people.getByRole("textbox", { name: "Invite email", exact: true }).fill("player@example.test");
    await people.getByRole("button", { name: "Create invite link" }).click();
    const field = people.getByRole("textbox", { name: "Invite link", exact: true });
    await expect(field).toHaveValue(/^https:\/\/test-emulated-host\.trycloudflare\.com\/t\/tbl_[\w-]+\/join\?invite=oti_/);
    const invitation = new URL(await field.inputValue());
    await people.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await openDesktopHost(page);
    await expect(panel.locator(".desktop-host-url")).toHaveCount(0);
    await expect(copy).toBeEnabled();
    await expect(copy).toHaveAttribute("title", "Copy invite link");
    await expect(panel).toContainText("Copy includes your latest one-time invitation");
    await expect(panel).not.toContainText("oti_");
    if (evidence) {
      await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
      await copy.hover();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator("body")).not.toContainText(invitation.searchParams.get("invite")!);
      await page.screenshot({ path: info.outputPath("invite.png"), animations: "disabled" });
    }
    await copy.click();
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(invitation.href);
    const gate = await readFile(address, "utf8");
    expect(gate).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await fetchGate(gate, invitation)).body).toContain(invitation.pathname.replace("/join", "/assets/"));
    const api = new URL("./api/v1/", invitation);
    const token = invitation.searchParams.get("invite");
    const preview = await fetchGate(gate, new URL("invites/preview?token=" + token, api));
    expect(preview.status).toBe(200);
    const { expectedUpdatedAt } = JSON.parse(preview.body) as { expectedUpdatedAt: string };
    const accepted = await fetchGate(gate, new URL("invites/accept", api), {
      data: { token, expectedUpdatedAt, accountMode: "new", email: "player@example.test", password: randomUUID(), displayName: "Mira" }
    });
    expect(accepted.status).toBe(200);
    expect(accepted.cookie).toMatch(/^__Secure-tbl_/);
    const player = await fetchGate(gate, new URL("auth/session", api), { cookie: accepted.cookie });
    expect(player.status).toBe(200);
    expect(JSON.parse(player.body)).toMatchObject({ serverAdmin: false, user: { displayName: "Mira" }, memberships: [{ role: "player" }] });
    await panel.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(method).toHaveValue("cloudflare");
    await expect(copy).toBeDisabled();
    await expect(fetchGate(gate, invitation)).rejects.toThrow();
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
