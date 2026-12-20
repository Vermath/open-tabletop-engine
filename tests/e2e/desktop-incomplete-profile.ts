// Run the same startup check as Electron in a child with a clean environment.
// The test owns this temporary profile and checks the backup files on return.
import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { desktopDataPaths, shutdownDesktopResources } from "../../apps/desktop/src/desktop-runtime.js";
import { startDesktopHost } from "../../apps/desktop/src/local-host.js";

const profile = process.argv[2];
assert(profile);
await assert.rejects(async () => {
  const host = await startDesktopHost(desktopDataPaths(profile), resolve("apps/web/dist"), async () => false);
  if (host) await shutdownDesktopResources(host);
}, /Incomplete table folder.*Restore .*opentabletop\.sqlite/);
