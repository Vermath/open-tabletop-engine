import { defineConfig } from "@playwright/test";

// The launcher chooses a loopback port. The test stops and restarts it and
// Chromium with separate, persistent profiles under a temporary directory.
export default defineConfig({
  testDir: "./tests/local",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? "github" : "list",
});
