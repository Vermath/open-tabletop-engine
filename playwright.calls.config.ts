import { defineConfig } from "@playwright/test";
import { tabletopTests } from "./playwright.config.js";

// Run the same call journey against Vite or a built application. Only this
// disposable test instance advertises calls and uses synthetic capture.
const tests = tabletopTests(process.env.OTTE_TEST_BUILT_CALLS === "true");
export default defineConfig({
  ...tests,
  testDir: "./tests/e2e",
  testMatch: "**/native-call.journey.ts",
  webServer: Array.isArray(tests.webServer) ? tests.webServer.map((server) => ({
    ...server, reuseExistingServer: false,
    env: { ...server.env, OTTE_TABLE_CALLS: "direct", OTTE_TABLE_CALL_ICE_URLS: "", OTTE_TABLE_CALL_TURN_SECRET: "" },
  })) : tests.webServer,
  use: {
    ...tests.use,
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  },
});
