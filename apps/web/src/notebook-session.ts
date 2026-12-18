import { tableStorageKey } from "./table-path.js";

/** A sign-out or account switch in a sibling tab ends this live notebook.
 * Inspect the change itself: a new sign-in may already have restored the cookie
 * hint. Never let a storage event grant access to a new session. */
export function watchNotebookSession(userId: string, writing: Map<string, string>, end: () => void) {
  const transport = tableStorageKey("otte:sessionTransport");
  const account = tableStorageKey("otte:userId");
  function changed(event: StorageEvent) {
    const logout = event.key === transport && event.oldValue === "cookie" && event.newValue === null;
    const switched = event.key === account && event.newValue && event.newValue !== userId;
    if (!logout && !switched) return;
    try { if (event.storageArea !== window.localStorage) return; } catch { return; }
    stop();
    writing.clear();
    end();
  }
  function stop() { window.removeEventListener("storage", changed); }
  window.addEventListener("storage", changed);
  return stop;
}
