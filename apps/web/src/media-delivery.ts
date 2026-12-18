import type { AudioTrack, MapAsset } from "@open-tabletop/core";

type Delivery = (assetId: string) => Promise<{ url: string }>;
type Media = (AudioTrack | MapAsset) & { deliveryUrl?: string };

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
  const pending = new Map<string, ReturnType<Delivery>>();
  const resolve = async <T extends Media>(row: T): Promise<T> => {
    const item = original(row);
    if ("playing" in item && !item.playing) return item;
    const id = /^\/api\/v1\/assets\/([\w.-]+)\/blob$/.exec(item.url)?.[1];
    if (!id || (!("playing" in item) && id !== item.id)) return item;
    try {
      const request = pending.get(id) ?? sign(id);
      pending.set(id, request);
      return { ...item, deliveryUrl: (await request).url };
    } catch {
      return item;
    }
  };
  return Promise.all([Promise.all(assets.map(resolve)), Promise.all(tracks.map(resolve))]);
}
