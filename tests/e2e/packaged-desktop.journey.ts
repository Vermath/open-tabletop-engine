import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { createOwner, desktopTestEnv } from "./desktop-fixtures.js";
import { expectCurrentCampaign } from "./table-seats.js";

const release = join(process.cwd(), "apps", "desktop", "release");

/** electron-builder leaves the unpacked app next to the installer, in a folder named for its platform. */
function packagedApp(): string {
  const candidates = readdirSync(release).flatMap((folder) => [
    join(release, folder, "OpenTabletop.exe"),
    join(release, folder, "OpenTabletop.app", "Contents", "MacOS", "OpenTabletop"),
    join(release, folder, "@open-tabletopdesktop"),
  ]).filter(existsSync);
  if (candidates.length !== 1) throw new Error(`Expected one packaged app in ${release}, found ${candidates.length}.`);
  return candidates[0]!;
}

test("the packaged app opens, creates a campaign and finds it again", async () => {
  const root = await mkdtemp(join(tmpdir(), "otte-packaged-"));
  const sandbox = process.platform === "linux" ? ["--no-sandbox"] : [];
  const launch = () => electron.launch({ executablePath: packagedApp(), args: [...sandbox, `--user-data-dir=${join(root, "profile")}`], env: desktopTestEnv() });
  const campaign = "Packaged table";
  const email = "packaged-owner@example.test";
  const password = randomUUID();
  try {
    for (const first of [true, false]) {
      const app = await launch();
      try {
        expect(await app.evaluate((main) => main.app.isPackaged)).toBe(true);
        const window = await app.firstWindow();
        if (first) {
          await createOwner(window, campaign, email, password);
        } else {
          const login = window.getByRole("textbox", { name: "Login email" });
          await expect(login.or(window.getByLabel("Current campaign", { exact: true }))).toBeVisible();
          if (await login.isVisible()) {
            await login.fill(email);
            await window.getByLabel("Login password").fill(password);
            await window.getByRole("button", { name: "Login", exact: true }).click();
          }
        }
        await expectCurrentCampaign(window, campaign);
      } finally {
        await app.close();
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
