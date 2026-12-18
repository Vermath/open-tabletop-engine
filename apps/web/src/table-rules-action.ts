import { browserUuid } from "./browser-uuid.js";
import type { TableRuleAction, TableRuleCommand, TableRules } from "@open-tabletop/api-contracts";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiGet, apiPost, getSessionTransportEpoch } from "./api.js";
import type { TableRuleContext } from "./table-rules-state.js";

interface Attempt {
  command: TableRuleCommand;
  key: string;
  onConfirmed?: () => void;
}

export interface RuleResponse {
  source: TableRules;
  result: TableRules;
}

/** A GET can refresh linked definitions without changing the board revision.
 * Prefer a newer socket snapshot to a response started against an older one. */
export function currentRules(source: TableRules, receipt?: RuleResponse): TableRules {
  if (!receipt || receipt.result.campaignId !== source.campaignId) return source;
  const { result } = receipt;
  if (result.updatedAt === source.updatedAt) return receipt.source === source ? result : source;
  return result.updatedAt && (!source.updatedAt || result.updatedAt > source.updatedAt) ? result : source;
}

export function useTableRules(
  { board: source, onRefresh }: TableRuleContext,
  userId: string,
  active: boolean,
  committed: (action: TableRuleAction, result: TableRules) => void,
) {
  const [receipt, setReceipt] = useState<RuleResponse>();
  const [uncertain, setUncertain] = useState<Attempt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const writing = useRef<AbortController | null>(null);
  const path = "/api/v1/campaigns/" + encodeURIComponent(source.campaignId) + "/table-rules";
  const board = currentRules(source, receipt);

  useEffect(() => () => {
    reading.current?.abort();
    writing.current?.abort();
  }, [path, userId]);

  function refreshTable() {
    void onRefresh().catch(() => setError("The table couldn’t refresh. Reopen Rules to check the latest state."));
  }

  function accessLost(cause: unknown) {
    if (!(cause instanceof ApiError) || (cause.status !== 401 && cause.status !== 403 && cause.status !== 404)) return false;
    setRevoked(true);
    refreshTable();
    return true;
  }

  async function reload() {
    if (writing.current) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const { signal } = controller;
    const epoch = getSessionTransportEpoch();
    try {
      const result = await apiGet<TableRules>(path, { signal });
      if (!signal.aborted && getSessionTransportEpoch() === epoch) {
        setReceipt((old) => ({ source, result: currentRules(result, old) }));
      }
    } catch (cause) {
      if (!signal.aborted && getSessionTransportEpoch() === epoch && !accessLost(cause)) {
        setError("Couldn’t refresh rule previews. Check your connection and retry.");
      }
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }

  // Scene edits and clock changes can affect a preview without changing the rules themselves.
  useEffect(() => {
    if (active) void reload();
    return () => reading.current?.abort();
  }, [active, path, userId]);

  async function submit(attempt: Attempt) {
    if (writing.current || revoked) return;
    reading.current?.abort();
    const controller = new AbortController();
    writing.current = controller;
    const { signal } = controller;
    const epoch = getSessionTransportEpoch();
    let conflict = false;
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<TableRules>(path, attempt.command, { signal, idempotencyKey: attempt.key });
      if (signal.aborted || getSessionTransportEpoch() !== epoch) return;
      setUncertain(undefined);
      setReceipt({ source, result });
      attempt.onConfirmed?.();
      committed(attempt.command, result);
      refreshTable();
    } catch (cause) {
      if (signal.aborted || getSessionTransportEpoch() !== epoch || accessLost(cause)) return;
      if (cause instanceof ApiError && cause.status < 500) {
        setUncertain(undefined);
        setError(cause.message);
        conflict = cause.status === 409;
      } else {
        // Retain the original revision and key even if a realtime update arrived in the meantime.
        setUncertain(attempt);
        setError("Delivery unconfirmed. Retry safely with the same request or check History before continuing.");
      }
    } finally {
      writing.current = null;
      if (!signal.aborted) setBusy(false);
      if (conflict) { void reload(); refreshTable(); }
    }
  }

  return {
    board, busy: busy || !!uncertain, error, revoked,
    retry: uncertain && (() => void submit(uncertain)),
    dismiss: () => { setUncertain(undefined); setError(""); },
    send(action: TableRuleAction, onConfirmed?: () => void) {
      if (uncertain) return;
      void submit({
        command: { ...action, expectedUserId: userId, expectedUpdatedAt: board.updatedAt },
        key: browserUuid(),
        onConfirmed,
      });
    },
  };
}
