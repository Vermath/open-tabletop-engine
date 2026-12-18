import { useEffect, useState } from "react";
import type { DeviceDraftStatus } from "./use-device-draft.js";

/** Show removal guidance only for the edit the user tried to discard. */
export function useDraftDiscard<T>(device: { status: DeviceDraftStatus; discard(value: T): boolean }, draft: T, baseline: T) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => setBlocked(false), [draft]);
  function discard() {
    const removed = device.discard(baseline);
    setBlocked(!removed);
    return removed;
  }
  const notice = blocked && (device.status === "failed" || device.status === "conflict") ? <small role="alert" className="creator-error">
    {device.status === "conflict"
      ? "Couldn’t discard the draft because the device copy changed. Copy your edits before reloading to review the other version."
      : "Couldn’t remove the draft from this device. Your edits are still here. Check browser storage and try again."}
  </small> : undefined;
  return { discard, notice };
}
