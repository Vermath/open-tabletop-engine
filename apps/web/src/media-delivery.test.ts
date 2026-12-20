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

describe("snapshot media signing", () => {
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
