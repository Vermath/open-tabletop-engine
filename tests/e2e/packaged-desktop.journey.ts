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
        if (first) {
          const inventory = await app.evaluate(({ app }) => {
            // Inspect the files Electron can actually open inside the ASAR.
            const fs = process.getBuiltinModule("node:fs");
            const root = app.getAppPath();
            const workspace = root + "/node_modules/@open-tabletop";
            const files = fs.readdirSync(root + "/dist", { recursive: true, encoding: "utf8" });
            for (const name of fs.readdirSync(workspace)) {
              const base = workspace + "/" + name;
              files.push(...fs.readdirSync(base, { recursive: true, encoding: "utf8" })
                .map((path) => name + "/" + path.replaceAll("\\", "/"))
                .filter((path) => !path.includes("/node_modules/")));
            }
            const forbidden = files.filter((file) =>
              /(?:^|\/)(?:src|storage|uploads|fixtures)(?:\/|$)|\.(?:test|spec)\.|\bvitest\.setup\./.test(file));
            const required = ["main.js", "api/dist/runtime.js", "api/demo-art/NOTICE", "web/dist/server/static-runtime.js",
              "api-contracts/TYPE_CONTRACT_NOTICE.md", "system-sdk/CONTENT_NOTICE.md"];
            return { forbidden, missing: required.filter((file) => !files.includes(file)) };
          });
          expect(inventory).toEqual({ forbidden: [], missing: [] });
        }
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
