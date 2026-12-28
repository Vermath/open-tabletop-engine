import { defineConfig, devices } from "@playwright/test";
import { developmentServer } from "./tests/e2e/development-server.js";

const apiPort = Number(process.env.OTTE_E2E_API_PORT ?? 4100);
const webPort = Number(process.env.OTTE_E2E_WEB_PORT ?? 5174);
const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
const webBaseUrl = `http://127.0.0.1:${webPort}`;
const reuseExistingServer = process.env.OTTE_E2E_REUSE_SERVER === "true";

const reverseBatch = process.env.OTTE_E2E_REVERSE_BATCH;
const reporter = process.env.CI ? "github" : "list";

export function tabletopTests(builtWeb = false) {
  // Exercise the standard journeys against the static runtime as well as Vite.
  // Build the web app first. The normal server proxies the disposable API.
  const useBuiltClient = builtWeb || process.env.OTTE_TEST_BUILT_WEB === "true";
  return defineConfig({
    testDir: builtWeb ? "./tests/web-build" : "./tests/e2e",
    // The adjacent *.test.ts files run under node:test via pnpm test:e2e-support.
    testMatch: "**/*.spec.ts",
    testIgnore: [
      "**/bootstrap.spec.ts",
      "**/canonical-public-journey.spec.ts",
      "**/demo-presentation.spec.ts",
      "**/multiplayer-recovery.spec.ts",
    ],
    fullyParallel: false,
    workers: 1,
    timeout: 30_000,
    expect: {
      timeout: 5_000,
    },
    reporter: reverseBatch ? [[reporter], ["./tests/e2e/verify-test-order.ts"]] : reporter,
    use: {
      baseURL: webBaseUrl,
      extraHTTPHeaders: { Origin: webBaseUrl },
      actionTimeout: 30_000,
      navigationTimeout: 60_000,
      trace: process.env.CI ? "retain-on-failure" : "on-first-retry",
    },
    webServer: [
      {
        command: "node tests/e2e/start-api.mjs",
        url: `${apiBaseUrl}/api/v1/health`,
        timeout: 30_000,
        reuseExistingServer,
        env: {
          ...process.env,
          OTTE_E2E_API_PORT: String(apiPort),
          OTTE_CORS_ALLOWED_ORIGINS: webBaseUrl,
          OTTE_WEB_ORIGIN: webBaseUrl,
          OTTE_MCP_OAUTH_CLIENTS: JSON.stringify([{
            client_id: "test-client", client_name: "Campaign companion", redirect_uris: [webBaseUrl + "/client-return"],
          }, {
            client_id: "otte-codex", client_name: "Codex on this device", redirect_uris: ["http://127.0.0.1/callback"],
          }]),
        },
      },
      useBuiltClient ? {
        command: "pnpm --filter @open-tabletop/web start",
        url: webBaseUrl,
        timeout: 30_000,
        reuseExistingServer,
        env: {
          ...process.env, VITE_API_URL: apiBaseUrl,
          HOST: "127.0.0.1", PORT: String(webPort), OTTE_API_URL: apiBaseUrl,
        },
      } : developmentServer(webPort, apiBaseUrl, { timeout: 30_000, bundled: true, reuseExistingServer }),
    ],
    projects: [
      {
        name: "chromium",
        use: { ...devices["Desktop Chrome"] },
      },
    ],
  });
}

// Only the reverse runner selects its private, numbered imports. They do not
// match Playwright's normal spec patterns, even during another concurrent run.
export default reverseBatch
  ? { ...tabletopTests(), testMatch: `**/output/${reverseBatch}/*.ordered.mjs` }
  : tabletopTests();
