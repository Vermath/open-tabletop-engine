export interface AssetDelivery {
  url: string;
  delivery?: "signed_blob" | "cdn";
  expiresAt?: string;
}

/** The signed path can go through the same web proxy that serves the board.
 * Keep CDN, configured public servers, and cross-origin development setups intact. */
export function assetLink(assetId: string, delivery: AssetDelivery, apiBase: string, webOrigin: string): string {
  if (!delivery.url) throw new Error("No link was returned. Try creating another link.");
  if (delivery.delivery !== "signed_blob" || (apiBase && apiBase !== webOrigin)) return delivery.url;
  const url = new URL(delivery.url, webOrigin);
  const internal = ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(url.hostname) || url.hostname.endsWith(".internal");
  if (!internal || url.pathname !== `/api/v1/assets/${encodeURIComponent(assetId)}/blob`) return delivery.url;
  return new URL(url.pathname + url.search, webOrigin).href;
}

export async function copyAssetLink(url: string, clipboard: Pick<Clipboard, "writeText"> | undefined): Promise<boolean> {
  if (!clipboard?.writeText) return false;
  try {
    await clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
