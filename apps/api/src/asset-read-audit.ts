import { createTimestamped, type AuditLog, type MapAsset } from "@open-tabletop/core";
import { isRecord } from "./route-input.js";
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
      ...(input.status === "served" ? { deliveryCount: 1, totalBytes: input.bytes ?? 0 } : {}),
      cacheControl: input.cacheControl,
      variant: input.variant,
      provider: asset.storage?.provider ?? "missing",
      lifecycleStatus: asset.lifecycle?.status ?? "active",
    },
  });
}

// Group only successful deliveries written in this format. Leave historical
// audit records and individual access denials or storage failures untouched.
function deliveryKey(log: AuditLog): string | undefined {
  if (log.action !== "asset.delivery" || log.actorType !== "system" || !isRecord(log.after)) return;
  const facts = log.after;
  if (facts.status !== "served" || typeof facts.deliveryCount !== "number" || typeof facts.totalBytes !== "number") return;
  return JSON.stringify([log.campaignId, log.targetId, facts.accessMode, facts.variant, facts.provider, facts.lifecycleStatus]);
}

export function auditActivityTime(log: AuditLog): string {
  return log.action === "asset.delivery" && isRecord(log.after) && log.after.status === "served" && log.after.deliveryCount
    ? log.updatedAt ?? log.createdAt : log.createdAt;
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
  // A state restore, campaign removal or archive merge replaces the log array.
  const indexes = new WeakMap<AuditLog[], Map<string, number>>();
  function writeBatch(pendingBatch: AuditLog[]) {
    // A campaign deletion can commit while this batch is waiting for the
    // writer. Do not recreate records the deletion just removed.
    const campaigns = new Set(store.state.campaigns.map((campaign) => campaign.id));
    const batch = pendingBatch.filter((log) => log.campaignId && campaigns.has(log.campaignId));
    if (!batch.length) return;
    const logs = store.state.auditLogs;
    let index = indexes.get(logs);
    if (!index) {
      index = new Map();
      for (const [position, log] of logs.entries()) {
        const key = deliveryKey(log);
        if (key) index.set(key, position);
      }
      indexes.set(logs, index);
    }
    const length = logs.length;
    const replaced = new Map<number, AuditLog>();
    try {
      for (const log of batch) {
        const key = deliveryKey(log);
        const position = key ? index.get(key) : undefined;
        const previous = position !== undefined ? logs[position] : undefined;
        if (position === undefined || !previous || deliveryKey(previous) !== key) {
          if (key) index.set(key, logs.length);
          logs.push(log);
          continue;
        }
        if (position < length && !replaced.has(position)) replaced.set(position, previous);
        const facts = previous.after as { deliveryCount: number; totalBytes: number };
        const last = log.after as { totalBytes: number };
        logs[position] = {
          ...previous, updatedAt: log.createdAt,
          after: { ...last, deliveryCount: facts.deliveryCount + 1, totalBytes: facts.totalBytes + last.totalBytes },
        };
      }
      store.save();
      store.flush?.();
    } catch (error) {
      logs.length = length;
      for (const [position, original] of replaced) logs[position] = original;
      indexes.delete(logs);
      throw error;
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    if (pending.length === 0) return draining;
    const batch = pending;
    pending = [];
    draining = draining.then(() => coordinator.runExclusive(() => writeBatch(batch))).catch(reportError);
    return draining;
  }

  function record(asset: MapAsset, delivery: Delivery): void {
    pending.push(assetDeliveryAudit(asset, delivery));
    if (pending.length >= 128) void flush();
    else timer ??= setTimeout(flush, 40).unref();
  }
  return { record, flush };
}
