import { spawnSync } from "node:child_process";

// The owner bootstrap needs an empty deployment, so each suite starts its own servers.
// Run both even after a failure, so one report shows every problem.
let failed = 0;
for (const suite of ["representative", "bootstrap"]) {
  const { status } = spawnSync("pnpm", ["exec", "playwright", "test", "-c", "playwright.crossbrowser.config.ts", ...process.argv.slice(2)], {
    stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, OTTE_CROSSBROWSER_SUITE: suite },
  });
  if (status !== 0) failed ||= status ?? 1;
}
process.exit(failed);
