import { createFirstOwner } from "./first-owner.js";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { _electron, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { expectCurrentCampaign } from "./table-seats.js";

const desktop = createRequire(new URL("../../apps/desktop/package.json", import.meta.url));
const relay = createRequire(new URL("../../apps/relay/package.json", import.meta.url));

export async function openDesktopHost(page: Page) {
  const launcher = page.getByRole("button", { name: "Desktop host", exact: true });
  await expect(launcher).toBeInViewport();
  await launcher.click();
  const dialog = page.getByRole("dialog", { name: "Desktop hosting", exact: true });
  await expect(dialog).toBeVisible();
  return dialog.getByRole("region", { name: "Desktop host" });
}

export async function closeDesktopHost(page: Page) {
  await page.getByRole("button", { name: "Close desktop host" }).click();
  await expect(page.getByRole("dialog", { name: "Desktop hosting", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Desktop host", exact: true })).toBeFocused();
}

export function desktopTestEnv() {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("OTTE_") && name !== "ELECTRON_RUN_AS_NODE" && name !== "NODE_OPTIONS") env[name] = value;
  }
  return env;
}

export function launchDesktop(profile: string, options: { localRelay?: string; backupRetention?: number; cloudflared?: string; scale?: number } = {}) {
  const env = desktopTestEnv();
  if (options.localRelay) env.OTTE_RELAY_URL = options.localRelay;
  if (options.cloudflared) env.OTTE_CLOUDFLARED_PATH = options.cloudflared;
  if (options.backupRetention) env.OTTE_SQLITE_BACKUP_RETENTION_COUNT = String(options.backupRetention);
  return _electron.launch({
    executablePath: desktop("electron"),
    args: ["--user-data-dir=" + profile, ...(options.scale ? ["--force-device-scale-factor=" + options.scale] : []), resolve("apps/desktop/dist/main.js")],
    env,
  });
}

export async function createOwner(page: Page, campaign: string, email: string, password: string) {
  await createFirstOwner(page, { campaign, email, password });
}

export async function invitePlayers(host: Page, emails: string[]) {
  await host.getByRole("button", { name: "Manage", exact: true }).click();
  const people = host.getByRole("region", { name: "Manage workspace panel" });
  await people.getByRole("button", { name: /^People\b/ }).click();
  const field = people.getByRole("textbox", { name: "Invite token", exact: true });
  const invitations: string[] = [];
  for (const email of emails) {
    await people.getByRole("textbox", { name: "Invite email", exact: true }).fill(email);
    await people.getByRole("combobox", { name: "Invite role" }).selectOption("player");
    await people.getByRole("button", { name: "Create invite link" }).click();
    await expect.poll(async () => {
      if (!await field.isVisible()) return false;
      const token = await field.inputValue();
      return token.startsWith("oti_") && !invitations.includes(token);
    }).toBe(true);
    invitations.push(await field.inputValue());
  }
  await people.getByRole("button", { name: "Close", exact: true }).click();
  await host.getByRole("button", { name: "Live Table", exact: true }).click();
  return invitations;
}

export async function joinDesktopTable(player: Page, invitation: URL, campaign: string, email: string, name: string, password: string = randomUUID()) {
  await player.goto(invitation.href);
  await player.getByRole("button", { name: "New account", exact: true }).click();
  await player.getByRole("textbox", { name: "Join email" }).fill(email);
  await player.getByRole("textbox", { name: "Display name" }).fill(name);
  await player.getByLabel("Join password").fill(password);
  await player.getByRole("button", { name: "Accept Invite" }).click();
  await expectCurrentCampaign(player, campaign);
}

export async function sendChat(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Chat message", exact: true }).fill(text);
  await page.getByRole("button", { name: "Send chat command", exact: true }).click();
}

export function watchForNote(page: Page, marker: string) {
  const leaks: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(marker) || req.postDataBuffer()?.includes(marker)) leaks.push(req.method());
  });
  page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
    if (payload.includes(marker)) leaks.push("WebSocket");
  }));
  return leaks;
}

// Wrangler uses the configured public address in each invitation. Allocate a
// loopback port first so the real Worker and Desktop agree without a cloud host.
export async function startLocalRelay(root: string) {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const address = reservation.address();
  reservation.close();
  await once(reservation, "close");
  if (!address || typeof address === "string") throw new Error("Could not allocate a relay port");
  const { port } = address;
  const origin = "http://127.0.0.1:" + port;
  process.env.WRANGLER_SEND_METRICS = "false";
  const worker: { stop(): Promise<void> } = await relay("wrangler").unstable_dev(resolve("apps/relay/src/index.ts"), {
    config: resolve("apps/relay/wrangler.jsonc"), ip: "127.0.0.1", port, local: true,
    vars: { PUBLIC_BASE_URL: origin }, envFiles: [], persistTo: join(root, "relay"),
    inspect: false, inspectorPort: 0, logLevel: "error",
    experimental: { disableDevRegistry: true, disableExperimentalWarning: true, watch: false, forceLocal: true, enableContainers: false },
  });
  return { origin, stop: () => worker.stop() };
}
