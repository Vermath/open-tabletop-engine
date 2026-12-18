import { browserUuid } from "./browser-uuid.js";
import type { TableTools, TableToolsCommand, TableToolsUpdate } from "@open-tabletop/api-contracts";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiGet, apiPost } from "./api.js";

/** Keep the retry key in memory only. A lost response must not write a vote to browser storage. */
export function useTableAction(campaignId: string, onUpdate: (update: TableToolsUpdate) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const path = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/table-tools";
  useEffect(() => () => { active.current?.abort(); }, [campaignId]);

  async function send(command: TableToolsCommand): Promise<boolean> {
    if (active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    try {
      const fingerprint = JSON.stringify(command);
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: browserUuid() };
      const result = await apiPost<TableTools>(path, command, { idempotencyKey: attempt.current.key, signal });
      if (signal.aborted) return false;
      attempt.current = null;
      onUpdate(result);
      return true;
    } catch (cause) {
      if (signal.aborted) return false;
      if (cause instanceof ApiError && cause.status < 500) {
        attempt.current = null;
        setError(cause.message);
        if (cause.status === 409) {
          try {
            const current = await apiGet<TableTools>(path, { signal });
            if (!signal.aborted) onUpdate(current);
          } catch {
            if (!signal.aborted) setError("Couldn’t refresh the table. Check your connection and retry.");
          }
        }
      } else {
        setError("Couldn’t confirm that action. Check your connection and try again.");
      }
      return false;
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  return { busy, send, error, dismiss: () => setError("") };
}
