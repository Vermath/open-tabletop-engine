import { defineConfig, devices } from "@playwright/test";

const port = process.env.OTTE_SAMPLE_PORT ?? "3158";
const baseURL = "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "./tests/sample",
  workers: 1,
  timeout: 90_000,
  use: { ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure" },
  webServer: {
    command: "node scripts/start-sample.mjs",
    url: baseURL + "/api/v1/health",
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: { ...process.env, OTTE_SAMPLE_PORT: port },
  },
});
