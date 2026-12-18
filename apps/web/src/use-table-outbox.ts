import { useLayoutEffect, useMemo, useRef } from "react";
import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { ApiError, apiPost, getSessionTransportEpoch, getSessionUserId, type CampaignMemberInfo } from "./api.js";
import { createTableOutbox } from "./table-outbox.js";
import { outboxSeatKey } from "./table-outbox-store.js";

interface Options {
  campaignId: string;
  userId: string;
  epoch: number;
  seat?: CampaignMemberInfo;
  ready: boolean;
  connected: boolean;
  isCurrent(): boolean;
  refresh(): Promise<unknown>;
  setStatus(text: string): void;
}

export function useTableOutbox(options: Options) {
  const { campaignId, userId, epoch, ready, connected } = options;
  const seatKey = ready ? outboxSeatKey(options.seat) : undefined;
  const callbacks = useRef(options);
  useLayoutEffect(() => { callbacks.current = options; });
  const outbox = useMemo(() => createTableOutbox(campaignId, userId, seatKey, {
    current: () => callbacks.current.ready && outboxSeatKey(callbacks.current.seat) === seatKey &&
      callbacks.current.isCurrent() && getSessionUserId() === userId && getSessionTransportEpoch() === epoch,
    online: () => navigator.onLine,
    allowed(item) {
      const permissions = callbacks.current.seat?.permissions;
      if (!permissions) return false;
      if (item.kind === "roll") return permissions.includes("dice.roll") &&
        (!item.data.macro?.inviteMessageId || permissions.includes("chat.read"));
      return permissions.includes("chat.read") && permissions.includes("chat.write") &&
        (!item.data.inlineRoll || permissions.includes("dice.roll"));
    },
    // Keep explicit server rejections visible. Retry only loss of connectivity
    // and transient gateway failures, always using the originally stored key.
    retryable: (error) => error instanceof ApiError ? [502, 503, 504].includes(error.status)
      : error instanceof TypeError && (!navigator.onLine || /failed to fetch|network|load failed/i.test(error.message)),
    async send(item, signal) {
      const seat = callbacks.current.seat;
      if (!seat || outboxSeatKey(seat) !== seatKey) throw new Error("The seat changed. Reopen the table.");
      const { id, role, createdAt } = seat;
      const route = item.kind === "roll" ? "/api/v1/dice/roll" : "/api/v1/chat/messages";
      return apiPost<DiceRoll | ChatMessage>(route, {
        ...item.data, expectedUserId: item.userId, expectedSeat: { id, role, createdAt },
      }, { signal, idempotencyKey: item.idempotencyKey });
    },
    reconciled(sent) {
      const callback = callbacks.current;
      callback.setStatus(`Delivered ${sent.length} queued ${sent.length === 1 ? "action" : "actions"}`);
      void callback.refresh().catch(() => {
        if (callback.isCurrent() && getSessionTransportEpoch() === epoch) callback.setStatus("Delivered. Waiting to refresh the table.");
      });
    },
  }), [campaignId, userId, epoch, seatKey]);

  useLayoutEffect(() => {
    if (!ready) return;
    const stop = outbox.start();
    window.addEventListener("online", outbox.connectionChanged);
    window.addEventListener("offline", outbox.connectionChanged);
    return () => {
      stop();
      window.removeEventListener("online", outbox.connectionChanged);
      window.removeEventListener("offline", outbox.connectionChanged);
    };
  }, [outbox, ready]);
  useLayoutEffect(() => {
    if (connected && ready) outbox.connectionChanged();
  }, [outbox, connected, ready]);
  return outbox;
}
