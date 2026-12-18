import { describe, expect, it, vi } from "vitest";
import { assetLink, copyAssetLink } from "./asset-link.js";

const origin = "https://play.example";
const path = "/api/v1/assets/map/blob?expiresAt=11%3A12&signature=signed%2Bvalue%3D";
const delivery = { delivery: "signed_blob" as const, url: "http://127.0.0.1:9999" + path };

describe("short-lived asset links", () => {
  it("uses the public board proxy without changing the signed path or query", () => {
    expect(assetLink("map", delivery, "", origin)).toBe(origin + path);
    expect(assetLink("map", { ...delivery, url: "http://api.railway.internal" + path }, origin, origin)).toBe(origin + path);
  });
  it("leaves CDNs, public servers, direct API bases and unrelated resources intact", () => {
    const url = "https://content.example" + path;
    expect(assetLink("map", { ...delivery, url }, "", origin)).toBe(url);
    expect(assetLink("map", { ...delivery, delivery: "cdn" }, "", origin)).toBe(delivery.url);
    expect(assetLink("map", delivery, "https://api.example", origin)).toBe(delivery.url);
    expect(assetLink("portrait", delivery, "", origin)).toBe(delivery.url);
  });
  it("offers manual copying when the clipboard is unavailable or permission is denied", async () => {
    const clipboard = { writeText: vi.fn().mockRejectedValueOnce(new Error("Permission denied")).mockResolvedValue(undefined) };
    await expect(copyAssetLink("image", undefined)).resolves.toBe(false);
    await expect(copyAssetLink("image", clipboard)).resolves.toBe(false);
    await expect(copyAssetLink("image", clipboard)).resolves.toBe(true);
    expect(clipboard.writeText).toHaveBeenCalledWith("image");
  });
});
