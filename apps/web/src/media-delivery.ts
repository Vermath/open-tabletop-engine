import type { AudioTrack, MapAsset } from "@open-tabletop/core";

type SignedLink = { url: string };
type Delivery = (assetId: string, signal: AbortSignal) => Promise<SignedLink>;
interface BatchDelivery {
  size: number;
  mapAssetId?: string;
  current(): boolean;
  sign(assetIds: string[], signal: AbortSignal): Promise<{ links: (SignedLink & { assetId: string })[] }>;
}
type Media = (AudioTrack | MapAsset) & { deliveryUrl?: string };
const signingDeadlineMs = 3_000;
// A newer server may advertise more. Keep a local ceiling on work per request.
const maxBatchSize = 64;
const maxConcurrentBatches = 4;

/** A stored link can belong to an earlier snapshot or an imported campaign. */
function original<T extends Media>(row: T): T {
  if (!("deliveryUrl" in row)) return row;
  const clean = { ...row };
  delete clean.deliveryUrl;
  return clean;
}

function managedId(row: Media) {
  if ("playing" in row && !row.playing) return;
  const id = /^\/api\/v1\/assets\/([\w.-]+)\/blob$/.exec(row.url)?.[1];
  if (id && ("playing" in row || id === row.id)) return id;
}

async function signMedia(ids: string[], sign: Delivery, batch?: BatchDelivery) {
  const links = new Map<string, string>();
  if (!ids.length) return links;
  const size = batch && Number.isInteger(batch.size) && batch.size > 1 && ids.length > 1
    ? Math.min(batch.size, maxBatchSize) : 1;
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
  // A sibling tab can change seats and switch back during the same refresh.
  // Once observed, that change invalidates the entire queue, even its last wave.
  let changedSeat = false;
  function current() {
    if (!changedSeat && batch && !batch.current()) {
      changedSeat = true;
      controller.abort();
    }
    return !changedSeat;
  }
  let offset = 0;
  async function worker() {
    while (!controller.signal.aborted && current() && offset < ids.length) {
      const start = offset;
      offset += size;
      try {
        if (batch && size > 1) {
          const chunk = ids.slice(start, offset);
          const result = await batch.sign(chunk, controller.signal);
          if (controller.signal.aborted || !Array.isArray(result?.links)) continue;
          const requested = new Set(chunk);
          for (const link of result.links) {
            if (requested.has(link?.assetId) && typeof link.url === "string" && link.url) {
              links.set(link.assetId, link.url);
            }
          }
        } else {
          const id = ids[start]!;
          const link = await sign(id, controller.signal);
          if (!controller.signal.aborted && link?.url) links.set(id, link.url);
        }
      } catch {
        // An omitted asset or a failed request keeps the original URL.
      }
    }
  }
  try {
    // Keep legacy servers on the existing single-link path.
    const length = batch ? Math.min(maxConcurrentBatches, Math.ceil(ids.length / size)) : ids.length;
    await Promise.race([Promise.all(Array.from({ length }, worker)), deadline]);
    if (!current()) links.clear();
    return links;
  } finally {
    clearTimeout(timer);
  }
}

/** A same-origin session needs no preparatory requests. For a CDN or
 * separate origin, share one freshly signed link per asset and snapshot. */
export async function mediaForSnapshot(
  assets: MapAsset[], tracks: AudioTrack[], sign?: Delivery, batch?: BatchDelivery
): Promise<[MapAsset[], AudioTrack[]]> {
  if (!sign) return [assets.map(original), tracks.map(original)];
  const imageIds = assets.map(managedId);
  const audioIds = tracks.map(managedId);
  const ids = new Set<string>();
  // Give the current map and live audio first use of the shared deadline.
  if (batch?.mapAssetId && imageIds.includes(batch.mapAssetId)) ids.add(batch.mapAssetId);
  const ordered = batch ? [audioIds, imageIds] : [imageIds, audioIds];
  for (const group of ordered) for (const id of group) if (id) ids.add(id);
  const links = await signMedia([...ids], sign, batch);
  function display<T extends Media>(item: T, id: string | undefined): T {
    const deliveryUrl = id && links.get(id);
    return deliveryUrl ? { ...item, deliveryUrl } : original(item);
  }
  return [assets.map((row, i) => display(row, imageIds[i])), tracks.map((row, i) => display(row, audioIds[i]))];
}
