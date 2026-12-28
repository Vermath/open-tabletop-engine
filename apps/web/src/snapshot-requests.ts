import type { Snapshot } from "./api.js";
import { replayHistory, type HistoryChange, type HistoryEvent } from "./realtime-history.js";
import { realtimeRefreshDebounceMs } from "./realtime-refresh.js";
import { realtimeHistoryLimit } from "./realtime-snapshot-delta.js";

/** A later read takes over. A live write only interrupts the current read:
 * the write may cover one token or clock while the read carries unrelated
 * records that are still needed to open or reconcile the workspace. */
export function createSnapshotRequests() {
  let request = 0;
  let revision = 0;
  let pending: HistoryEvent[] | undefined;

  function invalidate() {
    revision++;
    pending = undefined;
  }

  return {
    cancel() { request++; pending = undefined; },
    invalidate,
    recordHistory(change: HistoryChange, sequence: unknown, filteredFrom?: unknown) {
      if (!pending) return;
      if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence <= 0 || pending.length >= realtimeHistoryLimit) {
        return invalidate();
      }
      pending.push({ change, sequence, filteredFrom });
    },
    start() {
      const id = ++request;
      let observed = revision;
      pending = [];
      const current = () => id === request && revision === observed;
      return {
        current,
        finish() { if (id === request) pending = undefined; },
        mergeHistory(previous: Snapshot, next: Snapshot, latest: number) {
          if (!current() || !pending) return;
          const result = replayHistory(previous, next, latest, pending);
          if (!result) invalidate();
          return result;
        },
        async retryAfterWrite(stillHere: () => boolean) {
          if (id !== request || revision === observed || !stillHere()) return false;
          // Coalesce bursts and yield to newer requests, including scene switches.
          await new Promise(resolve => setTimeout(resolve, realtimeRefreshDebounceMs));
          if (id !== request || !stillHere()) return false;
          observed = revision;
          pending = [];
          return true;
        }
      };
    }
  };
}
