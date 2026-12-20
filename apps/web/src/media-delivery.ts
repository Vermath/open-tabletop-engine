import type { AudioTrack, MapAsset } from "@open-tabletop/core";

type SignedLink = { url: string };
type Delivery = (assetId: string, signal: AbortSignal) => Promise<SignedLink>;
type Media = (AudioTrack | MapAsset) & { deliveryUrl?: string };
const signingDeadlineMs = 3_000;

/** A stored link can belong to an earlier snapshot or an imported campaign. */
function original<T extends Media>(row: T): T {
  if (!("deliveryUrl" in row)) return row;
  const clean = { ...row };
  delete clean.deliveryUrl;
  return clean;
}

/** A same-origin session needs no preparatory requests. For a CDN or
 * separate origin, share one freshly signed link per asset and snapshot. */
export async function mediaForSnapshot(
  assets: MapAsset[], tracks: AudioTrack[], sign?: Delivery
): Promise<[MapAsset[], AudioTrack[]]> {
  if (!sign) return [assets.map(original), tracks.map(original)];
  // Bound only the optional signing requests. The media downloads can take
  // longer. Unblock the board even if a signer doesn't observe cancellation.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>(finish => {
    timer = setTimeout(() => {
      finish(undefined);
      controller.abort();
    }, signingDeadlineMs);
  });
  const pending = new Map<string, Promise<SignedLink | undefined>>();
  const resolve = async <T extends Media>(row: T): Promise<T> => {
    const item = original(row);
    if ("playing" in item && !item.playing) return item;
    const id = /^\/api\/v1\/assets\/([\w.-]+)\/blob$/.exec(item.url)?.[1];
    if (!id || (!("playing" in item) && id !== item.id)) return item;
    try {
      const request = pending.get(id) ?? Promise.race([sign(id, controller.signal), deadline]);
      pending.set(id, request);
      const link = await request;
      return link?.url ? { ...item, deliveryUrl: link.url } : item;
    } catch {
      return item;
    }
  };
  try {
    return await Promise.all([Promise.all(assets.map(resolve)), Promise.all(tracks.map(resolve))]);
  } finally {
    clearTimeout(timer);
  }
}
