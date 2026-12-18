import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { _electron, type Page } from "@playwright/test";

const desktop = createRequire(new URL("../../apps/desktop/package.json", import.meta.url));
const relay = createRequire(new URL("../../apps/relay/package.json", import.meta.url));

export function launchDesktop(profile: string, localRelay?: string) {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("OTTE_") && name !== "ELECTRON_RUN_AS_NODE" && name !== "NODE_OPTIONS") env[name] = value;
  }
  if (localRelay) env.OTTE_RELAY_URL = localRelay;
  return _electron.launch({
    executablePath: desktop("electron"),
    args: ["--user-data-dir=" + profile, resolve("apps/desktop/dist/main.js")],
    env,
  });
}

export async function createOwner(page: Page, campaign: string, email: string, password: string) {
  await page.getByRole("textbox", { name: "Owner email" }).fill(email);
  await page.getByRole("textbox", { name: "Owner display name" }).fill("Winter host");
  await page.getByLabel("Owner password").fill(password);
  await page.getByRole("textbox", { name: "Initial campaign name" }).fill(campaign);
  await page.getByRole("button", { name: "Create", exact: true }).click();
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
