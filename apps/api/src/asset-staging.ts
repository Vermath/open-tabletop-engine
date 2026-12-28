import type { MapAsset } from "@open-tabletop/core";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import type { AssetStorage } from "./asset-storage.js";

/** For new object IDs only. A provider may write an object before throwing. */
export function stageNewAssets(storage: Pick<AssetStorage, "put" | "delete">) {
  const attempted: MapAsset[] = [];
  const track = (asset: MapAsset) => { attempted.push(asset); };
  const writer: Pick<AssetStorage, "put"> = {
    put: async (asset, bytes, options) => {
      track(asset);
      asset.storage = await storage.put(asset, bytes, options);
      return asset.storage;
    },
  };
  const transaction: ArchiveAssetRestoreTransaction = {
    get restoredFiles() { return attempted.length; },
    async commit() { attempted.length = 0; },
    async rollback() {
      const failures: unknown[] = [];
      for (const object of [...attempted].reverse()) {
        try { await storage.delete(object); } catch (error) { failures.push(error); }
      }
      if (failures.length) throw new AggregateError(failures, "Failed to remove staged assets");
      attempted.length = 0;
    },
  };
  return { track, writer, transaction, attempted };
}
