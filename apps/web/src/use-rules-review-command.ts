import type { DndRulesMutationUndoDescriptor } from "@open-tabletop/api-contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, apiPost, getSessionTransportEpoch, type CampaignMemberInfo } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { errorMessage } from "./sheet-format.js";

export type ReviewInput<T> = T extends unknown ? Omit<T, "expectedUserId"> : never;
export interface ReviewTable {
  seat: CampaignMemberInfo;
  refresh(): Promise<unknown>;
  onUndo?(undo: DndRulesMutationUndoDescriptor): void;
}

/** Mount inside the seat/epoch-keyed dialog. A network retry repeats only
 * the exact reviewed command, never a later choice or a new revision. */
export function useRulesReviewCommand<Command extends { expectedUserId: string }, Receipt extends { undo?: DndRulesMutationUndoDescriptor }>(
  table: ReviewTable, route: "area-spells" | "opportunity-attacks" | "combat-zones", onSaved: (receipt: Receipt) => void,
) {
  const request = useRef<AbortController>(null);
  const retry = useRef<{ identity: string; key: string }>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => () => request.current?.abort(), []);

  async function send(command: ReviewInput<Command>, accepted?: () => void) {
    if (request.current) return;
    const epoch = getSessionTransportEpoch();
    const controller = new AbortController();
    request.current = controller;
    const current = () => !controller.signal.aborted && epoch === getSessionTransportEpoch();
    setBusy(true);
    setError("");
    try {
      const body = { ...command, expectedUserId: table.seat.userId };
      const path = "/api/v1/campaigns/" + encodeURIComponent(table.seat.campaignId) + "/" + route;
      const identity = JSON.stringify([path, body]);
      if (retry.current?.identity !== identity) retry.current = { identity, key: route + ":" + browserUuid() };
      const receipt = await apiPost<Receipt>(path, body, { idempotencyKey: retry.current.key, signal: controller.signal });
      if (!current()) return;
      retry.current = undefined;
      accepted?.();
      if (receipt.undo) table.onUndo?.(receipt.undo);
      onSaved(receipt);
      try { await table.refresh(); }
      catch { if (current()) setError("Saved. Reopen the table to refresh the results."); }
    } catch (cause) {
      if (!current()) return;
      setError(errorMessage(cause));
      if (cause instanceof ApiError && [403, 404, 409].includes(cause.status)) {
        await table.refresh().catch(() => undefined);
      }
    } finally {
      request.current = null;
      if (current()) setBusy(false);
    }
  }
  return { send, busy, error, setError };
}
