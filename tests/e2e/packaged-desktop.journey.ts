import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { createOwner, desktopTestEnv } from "./desktop-fixtures.js";
import { expectCurrentCampaign } from "./table-seats.js";

const release = join(process.cwd(), "apps", "desktop", "release");
const desktop = createRequire(new URL("../../apps/desktop/package.json", import.meta.url));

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
          // Measure the shipped main process, independent of the CI Node toolchain.
          const runtime = await app.evaluate(({ app }) => ({
            appVersion: app.getVersion(), arch: process.arch, platform: process.platform,
            electron: process.versions.electron, chromium: process.versions.chrome, node: process.versions.node,
          }));
          expect(runtime).toMatchObject({
            appVersion: desktop("./package.json").version, arch: process.arch, platform: process.platform,
            electron: desktop("electron/package.json").version, chromium: expect.any(String), node: expect.any(String),
          });
          const inventory = await app.evaluate(({ app }) => {
            // Inspect the files Electron can actually open inside the ASAR.
            const fs = process.getBuiltinModule("node:fs");
            const root = app.getAppPath();
            const resources = process.getBuiltinModule("node:path").dirname(root);
            const assets = resources + "/web/assets";
            const notices = fs.readFileSync(assets + "/THIRD_PARTY_NOTICES.txt", "utf8");
            for (const label of ["Alegreya Project Authors", "Figtree Project Authors", "3D Dice", "Ember Vault demo art", "Ember Vault hero voices"]) {
              if (!notices.includes(label)) throw new Error("Missing packaged notice for " + label);
            }
            if (fs.existsSync(assets + "/dice-box/.otte-source") || fs.existsSync(assets + "/dice-box.lock")) {
              throw new Error("Packaged web assets contain private dice synchronization files.");
            }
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
            const required = ["main.js", "cloudflare-session.js", "cloudflare-helper.js", "cloudflare-origin.js",
              "api/dist/runtime.js", "api/dist/ai-audio.js", "api/dist/ai-audio-render.js", "api/demo-art/NOTICE", "web/dist/server/static-runtime.js",
              "api-contracts/TYPE_CONTRACT_NOTICE.md", "system-sdk/CONTENT_NOTICE.md"];
            // Vite fingerprints the effects file. A voice keeps its public path in saved tracks.
            const effects = fs.readdirSync(assets).filter(file => /^table-effects-[\w-]+\.mp3$/.test(file));
            const voices = fs.readdirSync(assets + "/ember-vault").filter(file => file.endsWith(".mp3")).sort();
            for (const file of [...effects, ...voices.map(file => "ember-vault/" + file)]) {
              if (fs.statSync(assets + "/" + file).size === 0) throw new Error("Empty packaged audio file " + file);
            }
            return { forbidden, missing: required.filter((file) => !files.includes(file)), effects: effects.length, voices };
          });
          const recorded = readdirSync(join(process.cwd(), "apps/web/public/assets/ember-vault")).filter(file => file.endsWith(".mp3")).sort();
          expect(inventory).toEqual({ forbidden: [], missing: [], effects: 1, voices: recorded });
          await writeFile(join(release, "packaged-runtime.json"), JSON.stringify(runtime) + "\n");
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
