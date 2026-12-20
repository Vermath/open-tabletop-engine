import { afterEach, describe, expect, it, vi } from "vitest";
import { realtimeRefreshDebounceMs } from "./realtime-refresh.js";
import { createSnapshotRequests } from "./snapshot-requests.js";

describe("campaign snapshot ownership", () => {
  afterEach(() => vi.useRealTimers());

  it("coalesces live writes before retrying the interrupted read", async () => {
    vi.useFakeTimers();
    const reads = createSnapshotRequests();
    const read = reads.start();
    expect(read.current()).toBe(true);
    await expect(read.retryAfterWrite(() => true)).resolves.toBe(false);
    reads.invalidate();
    expect(read.current()).toBe(false);
    const retry = read.retryAfterWrite(() => true);
    reads.invalidate();
    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    await expect(retry).resolves.toBe(true);
    expect(read.current()).toBe(true);
    reads.invalidate();
    expect(read.current()).toBe(false);
  });

  it.each(["new request", "campaign change", "lost session"])("does not revive an old read after a %s", async (action) => {
    vi.useFakeTimers();
    const reads = createSnapshotRequests();
    let currentSeat = true;
    const old = reads.start();
    reads.invalidate();
    const retry = old.retryAfterWrite(() => currentSeat);
    const newer = action === "new request" ? reads.start() : undefined;
    if (action === "campaign change") reads.cancel();
    if (action === "lost session") currentSeat = false;
    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    await expect(retry).resolves.toBe(false);
    expect(old.current()).toBe(false);
    if (newer) expect(newer.current()).toBe(true);
  });

  it("immediately yields to a newer snapshot without scheduling retries", async () => {
    vi.useFakeTimers();
    const reads = createSnapshotRequests();
    const first = reads.start();
    const second = reads.start();
    reads.invalidate();
    await expect(first.retryAfterWrite(() => true)).resolves.toBe(false);
    await expect(second.retryAfterWrite(() => false)).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
