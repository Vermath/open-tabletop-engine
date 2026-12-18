import { createTimestamped, type AuditLog, type MapAsset } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

type Delivery = {
  status: "served" | "denied" | "unavailable" | "missing_bytes" | "signing_failed";
  accessMode: "signed" | "session";
  reason?: string;
  bytes?: number;
  cacheControl?: string;
  variant?: "thumbnail" | "optimized";
};

export function assetDeliveryAudit(asset: MapAsset, input: Delivery): AuditLog {
  // Snapshot only scalar delivery facts. Asset records may change before the
  // batch runs and their URLs and storage references do not belong in logs.
  return createTimestamped("audit", {
    campaignId: asset.campaignId,
    actorType: "system" as const,
    action: "asset.delivery",
    targetType: "asset",
    targetId: asset.id,
    after: {
      status: input.status,
      accessMode: input.accessMode,
      reason: input.reason,
      bytes: input.bytes,
      cacheControl: input.cacheControl,
      variant: input.variant,
      provider: asset.storage?.provider ?? "missing",
      lifecycleStatus: asset.lifecycle?.status ?? "active",
    },
  });
}

/** A scene can request dozens of thumbnails at once. Share a durable write
 * across that burst and keep slow persistence out of the image response. */
export function createAssetReadAudit(
  store: StateStore,
  coordinator: { runExclusive(operation: () => void): Promise<void> },
  reportError: (error: unknown) => void,
) {
  let pending: AuditLog[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let draining = Promise.resolve();

  function flush(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    if (pending.length === 0) return draining;
    const batch = pending;
    pending = [];
    draining = draining.then(() => coordinator.runExclusive(() => {
      store.state.auditLogs.push(...batch);
      store.save();
      store.flush?.();
    })).catch(reportError);
    return draining;
  }

  function record(asset: MapAsset, delivery: Delivery): void {
    pending.push(assetDeliveryAudit(asset, delivery));
    if (pending.length >= 128) void flush();
    else timer ??= setTimeout(flush, 40).unref();
  }
  return { record, flush };
}
