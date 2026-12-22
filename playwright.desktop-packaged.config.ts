import { defineConfig } from "@playwright/test";

// Opens the app that `pnpm --filter @open-tabletop/desktop dist` left in apps/desktop/release.
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/packaged-desktop.journey.ts",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? "github" : "list",
});
