import { defineConfig } from "@playwright/test";

// Electron starts its own loopback servers and needs a real or virtual display.
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/desktop-restart.journey.ts",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? "github" : "list",
});
