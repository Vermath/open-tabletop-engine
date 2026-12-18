import { access } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { shutdownDesktopResources } from "./desktop-runtime.js";
import { localTableDirectory, openLocalProfile, setLocalEnvironment } from "./local-profile.js";

async function run() {
  const root = localTableDirectory(process.argv.slice(2));
  if (!root) {
    console.log("pnpm table [--data-dir <absolute path>]\nStart a private table on this computer. The default folder is ~/.opentabletop/table.");
    return;
  }
  process.umask(0o077);
  setLocalEnvironment(process.env);
  const webRoot = fileURLToPath(new URL("../../web/.table-dist/", import.meta.url));
  await access(join(webRoot, "index.html"));
  // Import only after isolating all host settings, including providers and backups.
  const { startLocalHost } = await import("./local-host.js");
  const { paths, existing } = await openLocalProfile(root, webRoot);
  process.chdir(root);
  const host = await startLocalHost(paths, webRoot, async detail => { throw new Error(detail); }, {
    requireExistingSqlite: existing,
  });
  if (!host) return;

  const stop = async () => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    for (const failure of await shutdownDesktopResources(host)) {
      console.error(`Could not close ${failure.resource}. ${failure.message}`);
      process.exitCode = 1;
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(`Open ${host.web.url}`);
  console.log(`Table data is in ${paths.root}. Private notes stay in this browser profile.`);
  console.log("Press Ctrl+C to stop. Run the same command next time to reopen this table.");
}

run().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
