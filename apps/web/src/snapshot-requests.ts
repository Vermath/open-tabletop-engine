import { realtimeRefreshDebounceMs } from "./realtime-refresh.js";

/** A later read takes over. A live write only interrupts the current read:
 * the write may cover one token or clock while the read carries unrelated
 * records that are still needed to open or reconcile the workspace. */
export function createSnapshotRequests() {
  let request = 0;
  let revision = 0;
  return {
    cancel() { request++; },
    invalidate() { revision++; },
    start() {
      const id = ++request;
      let observed = revision;
      return {
        current: () => id === request && revision === observed,
        async retryAfterWrite(stillHere: () => boolean) {
          if (id !== request || revision === observed || !stillHere()) return false;
          // Coalesce bursts and yield to newer requests, including scene switches.
          await new Promise(resolve => setTimeout(resolve, realtimeRefreshDebounceMs));
          if (id !== request || !stillHere()) return false;
          observed = revision;
          return true;
        }
      };
    }
  };
}
