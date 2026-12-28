import type { FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

// While the writer is free, only one operation may change a given object's
// bytes. A restore also needs to hide temporary bytes from ordinary readers.
const reserved = new WeakMap<StateStore, Map<string, "restore" | "maintenance">>();
const readers = new WeakMap<StateStore, Map<string, number>>();
const releases = new WeakMap<FastifyRequest, () => void>();

export function assetBeingRestored(store: StateStore, id: string) {
  return reserved.get(store)?.get(id) === "restore";
}

export function checkAssetDestinations(store: StateStore, ids: readonly string[]) {
  const active = reserved.get(store);
  if (active?.size && ids.some((id) => active.has(id))) {
    throw Object.assign(new Error("Asset storage is being updated. Retry when the operation finishes."), { statusCode: 409 });
  }
}

// Streamed exports may not open the last file until long after the first.
// Readers can overlap each other. A restore must never expose staged bytes,
// even if a reader took its metadata snapshot before the upload started.
function reserveReads(store: StateStore, ids: readonly string[]) {
  if (ids.some((id) => assetBeingRestored(store, id))) {
    throw Object.assign(new Error("An asset is being restored. Retry after the import completes."), { statusCode: 409 });
  }
  const active = readers.get(store) ?? new Map<string, number>();
  readers.set(store, active);
  for (const id of ids) active.set(id, (active.get(id) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const id of ids) {
      const remaining = (active.get(id) ?? 0) - 1;
      if (remaining > 0) active.set(id, remaining);
      else active.delete(id);
    }
  };
}

export async function readAssetFiles<T>(store: StateStore, ids: readonly string[], read: () => Promise<T>): Promise<T> {
  const release = reserveReads(store, ids);
  try {
    return await read();
  } finally {
    release();
  }
}

export function reserveAssetResponse(store: StateStore, ids: readonly string[], reply: FastifyReply) {
  if (reply.raw.destroyed || reply.raw.writableFinished) throw new Error("Response already closed");
  const release = reserveReads(store, ids);
  reply.raw.once("close", release);
  reply.raw.once("finish", release);
}

export function reserveAssets(store: StateStore, ids: string[], purpose: "restore" | "maintenance") {
  checkAssetDestinations(store, ids);
  const reading = readers.get(store);
  if (reading?.size && ids.some((id) => reading.has(id))) {
    throw Object.assign(new Error("Asset transfer in progress. Retry when the transfer finishes."), { statusCode: 409 });
  }
  const active = reserved.get(store) ?? new Map<string, "restore" | "maintenance">();
  reserved.set(store, active);
  for (const id of ids) active.set(id, purpose);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const id of ids) active.delete(id);
  };
}

export function reserveArchiveDestinations(store: StateStore, request: FastifyRequest, ids: string[]) {
  if (ids.length) releases.set(request, reserveAssets(store, ids, "restore"));
}

export function releaseArchiveDestinations(request: FastifyRequest) {
  releases.get(request)?.();
  releases.delete(request);
}
