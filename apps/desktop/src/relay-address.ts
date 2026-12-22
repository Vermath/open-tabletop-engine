import { createHmac } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { joinDesktopPath } from "./desktop-runtime.js";
import type { RelayAddressStore, RelayTableResponse } from "./tunnel-client.js";

/**
 * The saved address lets one link survive restarts and network drops. Its host
 * token can publish that address, so the file stays private to this profile.
 */
export function relayAddressStore(profile: string, relayBaseUrl: string): RelayAddressStore {
  const path = joinDesktopPath(profile, "desktop-relay-address.json");
  return {
    async load() {
      const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      });
      if (text === undefined) return undefined;
      try {
        const saved = JSON.parse(text) as { relayBaseUrl?: unknown; table?: Partial<RelayTableResponse> };
        const table = saved.table;
        // An address belongs to the relay that issued it.
        if (saved.relayBaseUrl !== relayBaseUrl || !table) return undefined;
        const { slug, hostToken, publicUrl, expiresAt } = table;
        if (typeof slug !== "string" || !/^tbl_[A-Za-z0-9_-]{20,128}$/.test(slug)
          || typeof hostToken !== "string" || !hostToken || typeof publicUrl !== "string") return undefined;
        return { slug, hostToken, publicUrl, expiresAt: typeof expiresAt === "string" ? expiresAt : "" };
      } catch {
        // A damaged file only costs the old link. Sharing must still start.
        return undefined;
      }
    },
    async save(table) {
      const pending = path + ".tmp";
      await writeFile(pending, JSON.stringify({ relayBaseUrl, table }) + "\n", { encoding: "utf8", mode: 0o600, flush: true });
      await rename(pending, path);
    },
    async clear() {
      await rm(path, { force: true });
    },
  };
}

export function relayClientProof(secret: string): (clientId: string) => string {
  return (clientId) => createHmac("sha256", secret).update(clientId, "utf8").digest("hex");
}
