import type { FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

/** The archive journal restores bytes by destination ID. Two independent
 * compensations for one object would make the second rollback destructive. */
const reserved = new WeakMap<StateStore, Set<string>>();
const releases = new WeakMap<FastifyRequest, () => void>();

export function assetBeingRestored(store: StateStore, id: string) {
  return reserved.get(store)?.has(id) ?? false;
}

export function checkAssetDestinations(store: StateStore, ids: string[]) {
  if (ids.some((id) => assetBeingRestored(store, id))) {
    throw Object.assign(new Error("An archive is restoring one of these assets. Retry after the import finishes."), { statusCode: 409 });
  }
}

export function reserveArchiveDestinations(store: StateStore, request: FastifyRequest, ids: string[]) {
  if (!ids.length) return;
  checkAssetDestinations(store, ids);
  const active = reserved.get(store) ?? new Set<string>();
  reserved.set(store, active);
  for (const id of ids) active.add(id);
  releases.set(request, () => { for (const id of ids) active.delete(id); });
}

export function releaseArchiveDestinations(request: FastifyRequest) {
  releases.get(request)?.();
  releases.delete(request);
}
