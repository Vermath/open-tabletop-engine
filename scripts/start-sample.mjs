// Dedicated local sample. Never open a user's configured database, settings,
// upload directory or plugins. The two seeded users are for this process only.
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const port = Number(process.env.OTTE_SAMPLE_PORT ?? 3157);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid OTTE_SAMPLE_PORT");
if (process.env.NODE_ENV === "production") throw new Error("This sample uses development logins. Run it locally in development.");
const origin = `http://${host}:${port}`;
const webRoot = fileURLToPath(new URL("../apps/web/.sample-dist/", import.meta.url));
const cwd = process.cwd();
const root = await mkdtemp(join(tmpdir(), "open-tabletop-sample-"));
const uploadDir = join(root, "images");
const pluginRoot = join(root, "plugins");
let store, web, api, shutdown;
function close() {
  return shutdown ??= (async () => {
    try { await web?.close(); await api?.close(); }
    finally {
      store?.close();
      process.chdir(cwd);
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  })();
}

try {
  process.chdir(root);
  await Promise.all([mkdir(uploadDir), mkdir(pluginRoot)]);
  for (const key of Object.keys(process.env)) if (key.startsWith("OTTE_")) delete process.env[key];
  Object.assign(process.env, {
    OTTE_DEMO_SEED: "true", OTTE_WEB_ORIGIN: origin, OTTE_CORS_ALLOWED_ORIGINS: origin,
    OTTE_TABLE_CALLS: "direct", OTTE_TABLE_CALL_ICE_URLS: "",
  });
  const { buildApp } = await import("../apps/api/dist/app.js");
  const { SqliteStateStore } = await import("../apps/api/dist/sqlite-store.js");
  const { startWebStaticRuntime } = await import("../apps/web/.sample-dist/server/static-runtime.js");
  store = new SqliteStateStore(resolve(root, "sample.sqlite"), { seedDemo: true });
  api = await buildApp({ store, seedDemoPresentation: true, uploadDir, pluginRoot });
  const apiBaseUrl = await api.listen({ host, port: 0 });
  web = await startWebStaticRuntime({ host, port, root: webRoot, apiBaseUrl, tableCalls: "direct" });
  console.log(`Open ${origin} in two browser profiles to play both seats. The shared sample resets on exit.`);
  for (const name of ["SIGTERM", "SIGINT"]) process.once(name, () => { void close(); });
} catch (error) {
  await close();
  throw error;
}
