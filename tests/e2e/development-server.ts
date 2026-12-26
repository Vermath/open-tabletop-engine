interface ServerOptions {
  timeout: number;
  reuseExistingServer?: boolean;
  bundled?: boolean;
  command?: string;
}

/** Vite's root page can be a temporary loading screen while the first build runs. */
export function developmentServer(webPort: number, apiBaseUrl: string, options: ServerOptions) {
  const origin = `http://127.0.0.1:${webPort}`;
  const bundled = process.env.OTTE_BUNDLED_DEV ?? String(options.bundled ?? false);
  // External snapshots and preview builds provide their own root document.
  const waitForClient = !options.command && bundled === "true";
  return {
    command: options.command ?? `pnpm --filter @open-tabletop/web exec vite --host 127.0.0.1 --port ${webPort} --strictPort`,
    url: waitForClient ? origin + "/@otte/ready" : origin,
    timeout: options.timeout,
    reuseExistingServer: options.reuseExistingServer ?? false,
    env: {
      ...process.env,
      VITE_API_URL: apiBaseUrl,
      // Production builds use same-origin /api URLs through Vite preview.
      OTTE_DEV_API_URL: apiBaseUrl,
      OTTE_BUNDLED_DEV: bundled,
      OTTE_E2E_STATIC_DEV: String(waitForClient),
    },
  };
}
