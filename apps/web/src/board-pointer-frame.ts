/**
 * Keep the latest pointer sample available to pointerup even before React
 * paints. Only the active preview subscribes to per-frame coordinates.
 */
export function createPointerFrame<T>(initial: T) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    snapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(next: T) {
      if (current === next) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}
