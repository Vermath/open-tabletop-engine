import type { FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

// While the writer is free, only one operation may change a given object's
// bytes. A restore also needs to hide temporary bytes from ordinary readers.
const reserved = new WeakMap<StateStore, Map<string, "restore" | "maintenance">>();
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

export function reserveAssets(store: StateStore, ids: string[], purpose: "restore" | "maintenance") {
  checkAssetDestinations(store, ids);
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
