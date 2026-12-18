import { defineConfig, devices } from "@playwright/test";

const apiPort = Number(process.env.OTTE_E2E_API_PORT ?? 4100);
const webPort = Number(process.env.OTTE_E2E_WEB_PORT ?? 5174);
const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
const webBaseUrl = `http://127.0.0.1:${webPort}`;
const reuseExistingServer = process.env.OTTE_E2E_REUSE_SERVER === "true";

export function tabletopTests(builtWeb = false) {
  // Exercise the standard journeys against the static runtime as well as Vite.
  // Build the web app first. The normal server proxies the disposable API.
  const useBuiltClient = builtWeb || process.env.OTTE_TEST_BUILT_WEB === "true";
  return defineConfig({
    testDir: builtWeb ? "./tests/web-build" : "./tests/e2e",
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
    reporter: process.env.CI ? "github" : "list",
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
        },
      },
      {
        command: useBuiltClient ? "pnpm --filter @open-tabletop/web start"
          : `pnpm --filter @open-tabletop/web exec vite --host 127.0.0.1 --port ${webPort} --strictPort`,
        url: webBaseUrl,
        timeout: 30_000,
        reuseExistingServer,
        env: {
          ...process.env,
          VITE_API_URL: apiBaseUrl,
          // Load a bundled graph per fresh context. Avoid hundreds of round
          // trips on every reload while retaining the dev server and fixtures.
          OTTE_BUNDLED_DEV: process.env.OTTE_BUNDLED_DEV ?? "true",
          ...(useBuiltClient ? { HOST: "127.0.0.1", PORT: String(webPort), OTTE_API_URL: apiBaseUrl } : {}),
        },
      },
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
const reverseBatch = process.env.OTTE_E2E_REVERSE_BATCH;
export default reverseBatch
  ? { ...tabletopTests(), testMatch: `**/output/${reverseBatch}/*.ordered.mjs` }
  : tabletopTests();
