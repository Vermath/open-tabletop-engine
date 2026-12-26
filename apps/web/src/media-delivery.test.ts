import { assetDeliveryBatchSize } from "@open-tabletop/api-contracts";
import type { AudioTrack, MapAsset } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mediaForSnapshot } from "./media-delivery.js";

const at = "2026-07-15T16:00:00.000Z";
const imported = { campaignId: "camp", createdAt: at, updatedAt: at, deliveryUrl: "https://old.example/expired" };
const map = { ...imported, id: "map", name: "Map", url: "/api/v1/assets/map/blob", mimeType: "image/png", sizeBytes: 128 };
const music: MapAsset = { ...map, id: "music", name: "Music", url: "/api/v1/assets/music/blob", mimeType: "audio/ogg" };
const track: AudioTrack = { ...imported, id: "track", createdBy: "gm", name: "Music", url: music.url,
  playing: true, kind: "music", loop: true, volume: 1 };

afterEach(() => { vi.useRealTimers(); });

function library(count: number) {
  return Array.from({ length: count }, (_, i) => ({ ...map, id: "file" + i, url: "/api/v1/assets/file" + i + "/blob" }));
}

describe("snapshot media signing", () => {
  it("keeps a local ceiling when a server advertises a larger request size", async () => {
    const sign = vi.fn(async (_ids: string[]) => ({ links: [] }));
    await mediaForSnapshot(library(130), [], vi.fn(), { sign, size: 1000, current: () => true });
    const sizes = sign.mock.calls.map(([ids]) => ids.length);
    expect(sizes).toEqual([assetDeliveryBatchSize, assetDeliveryBatchSize, 2]);
  });

  it("uses the individual route for a single unique asset and never signs inactive tracks", async () => {
    const sign = vi.fn();
    const signOne = vi.fn(async () => ({ url: "/fresh" }));
    const [images, tracks] = await mediaForSnapshot([music], [track, { ...track, url: map.url, playing: false }], signOne,
      { sign, size: 64, current: () => true });
    expect(sign).not.toHaveBeenCalled();
    expect(signOne).toHaveBeenCalledTimes(1);
    expect(images[0]).toHaveProperty("deliveryUrl", "/fresh");
    expect(tracks[0]).toHaveProperty("deliveryUrl", "/fresh");
    expect(tracks[1]).not.toHaveProperty("deliveryUrl");
  });

  it("prioritizes the current map and playing audio in bounded, snapshot-local batches", async () => {
    const assets = library(320);
    const audio = { ...track, url: assets[318]!.url };
    const signOne = vi.fn();
    let revision = 1, active = 0, peak = 0;
    const sign = vi.fn(async (ids: string[]) => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return { links: ids.slice().reverse().map((assetId) => ({ assetId, url: `/signed/${revision}/${assetId}` })) };
    });
    const batch = { size: 64, mapAssetId: "file319", current: () => true, sign };
    for (; revision <= 2; revision++) {
      sign.mockClear();
      const [images, tracks] = await mediaForSnapshot(assets, [audio, audio, { ...audio, playing: false }], signOne, batch);
      expect(sign).toHaveBeenCalledTimes(5);
      expect(sign.mock.calls[0]![0].slice(0, 2)).toEqual(["file319", "file318"]);
      expect(sign.mock.calls.every(([ids]) => ids.length === 64)).toBe(true);
      expect(images.map((item) => item.id)).toEqual(assets.map((item) => item.id));
      const link = `/signed/${revision}/file318`;
      expect(images[318]).toHaveProperty("deliveryUrl", link);
      expect(tracks[0]).toHaveProperty("deliveryUrl", link);
      expect(tracks[1]).toHaveProperty("deliveryUrl", link);
      expect(tracks[2]).not.toHaveProperty("deliveryUrl");
    }
    expect(peak).toBe(4);
    expect(signOne).not.toHaveBeenCalled();
  });

  it("keeps originals for missing, malformed and failed links without retrying a denial", async () => {
    const signOne = vi.fn();
    const sign = vi.fn()
      .mockResolvedValueOnce({ links: [{ assetId: "file1", url: "/valid" }, { assetId: "file4", url: "/wrong-batch" }] })
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValueOnce({ links: [null, { assetId: "file5", url: 5 }] })
      .mockResolvedValueOnce({});
    const assets = [...library(8), { ...map, id: "mismatch" }, { ...map, url: "https://other.example/map.png" }];
    const [images] = await mediaForSnapshot(assets, [], signOne, { sign, size: 2, mapAssetId: "not-in-snapshot", current: () => true });
    expect(sign).toHaveBeenCalledTimes(4);
    expect(signOne).not.toHaveBeenCalled();
    expect(images[1]).toHaveProperty("deliveryUrl", "/valid");
    for (const image of images.filter((_, i) => i !== 1)) expect(image).not.toHaveProperty("deliveryUrl");
    expect(images.map((item) => item.url)).toEqual(assets.map((item) => item.url));
  });

  it("stops queued batches at the shared deadline and ignores late results", async () => {
    vi.useFakeTimers();
    const sign = vi.fn(async (ids: string[], _signal: AbortSignal) => {
      if (ids[0] !== "file0") await new Promise<void>((resolve) => setTimeout(resolve, 3_100));
      return { links: ids.map((assetId) => ({ assetId, url: "/signed/" + assetId })) };
    });
    const request = mediaForSnapshot(library(20), [], vi.fn(), { size: 2, current: () => true, sign });
    await vi.advanceTimersByTimeAsync(3_000);
    const [images] = await request;
    expect(images[0]).toHaveProperty("deliveryUrl", "/signed/file0");
    expect(sign.mock.calls.every(([, signal]) => signal.aborted)).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(sign).toHaveBeenCalledTimes(5);
    for (const image of images.slice(2)) expect(image).not.toHaveProperty("deliveryUrl");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("discards stale links and stops dispatch when the signed-in seat changes", async () => {
    let current = true;
    const sign = vi.fn(async (ids: string[]) => ({ links: ids.map((assetId) => ({ assetId, url: "/old-seat" })) }));
    const pending = mediaForSnapshot(library(20), [], vi.fn(), { size: 2, current: () => current, sign });
    current = false;
    const [images] = await pending;
    expect(sign).toHaveBeenCalledTimes(4);
    for (const image of images) expect(image).not.toHaveProperty("deliveryUrl");
  });

  it.each([8, 20])("discards every link if the original seat returns mid-request (%i assets)", async count => {
    let current = true;
    const finish: Array<() => void> = [];
    const sign = vi.fn((ids: string[], _signal: AbortSignal) => {
      const links = ids.map(assetId => ({ assetId, url: "/old-seat" }));
      return new Promise<{ links: typeof links }>(resolve => finish.push(() => resolve({ links })));
    });
    const pending = mediaForSnapshot(library(count), [], vi.fn(), { size: 2, current: () => current, sign });
    finish[0]!();
    await Promise.resolve(); // One completed batch before the seat changes.
    const started = finish.length;
    expect(started).toBe(count === 8 ? 4 : 5);
    current = false;
    finish[1]!();
    await Promise.resolve(); // Observe the change even with no chunks left to start.
    current = true;
    for (const complete of finish.slice(2)) complete();
    const [images] = await pending;
    expect(sign).toHaveBeenCalledTimes(started);
    expect(sign.mock.calls[0]![1].aborted).toBe(true);
    for (const image of images) expect(image).not.toHaveProperty("deliveryUrl");
  });

  it("keeps completed links and releases the board even when a stalled signer ignores abort", async () => {
    vi.useFakeTimers();
    let finishLate!: () => void;
    const stalled = new Promise<{ url: string }>(resolve => {
      finishLate = () => resolve({ url: "https://assets.example/late" });
    });
    const sign = vi.fn((id: string, _signal: AbortSignal) => id === "map" ? stalled :
      new Promise<{ url: string }>(resolve => setTimeout(() => resolve({ url: "https://assets.example/song" }), 2_900)));
    const pending = mediaForSnapshot([map, music], [track], sign);
    expect(sign).toHaveBeenCalledTimes(2);
    const signal = sign.mock.calls[0]![1];
    expect(sign.mock.calls[1]![1]).toBe(signal);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    const [[image, audio], [playing]] = await pending;
    expect(image?.url).toBe(map.url);
    expect(image).not.toHaveProperty("deliveryUrl");
    expect(audio).toHaveProperty("deliveryUrl", "https://assets.example/song");
    expect(playing).toHaveProperty("deliveryUrl", "https://assets.example/song");
    finishLate();
    await stalled;
    expect(image).not.toHaveProperty("deliveryUrl");
    expect(map.deliveryUrl).toBe(imported.deliveryUrl);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("falls back on rejection without waiting for the deadline and clears the batch timer", async () => {
    vi.useFakeTimers();
    const sign = vi.fn(async (id: string, _signal: AbortSignal) => {
      if (id === "music") throw new Error("Unavailable");
      return { url: "https://assets.example/map" };
    });
    const [[image, audio], [playing]] = await mediaForSnapshot([map, music], [track], sign);
    expect(sign).toHaveBeenCalledTimes(2);
    expect(image).toHaveProperty("deliveryUrl", "https://assets.example/map");
    expect(audio).not.toHaveProperty("deliveryUrl");
    expect(playing).not.toHaveProperty("deliveryUrl");
    expect(playing?.url).toBe(track.url);
    expect(vi.getTimerCount()).toBe(0);
    expect(sign.mock.calls[0]![1].aborted).toBe(false);
  });
});
