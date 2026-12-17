import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { loadOutbox, outboxLimit, outboxMaxAge, storeOutbox, type OutboundAction, type PendingPost } from "./table-outbox-store.js";

export interface OutboxView {
  items: PendingPost[];
  offline: boolean;
  persisted: boolean;
  sending?: string;
  error?: string;
}

interface Transport {
  current(): boolean;
  online(): boolean;
  send(item: PendingPost, signal: AbortSignal): Promise<ChatMessage | DiceRoll>;
  reconciled(items: PendingPost[]): void;
  retryable(error: unknown): boolean;
}

/** A tab can have one active sender per table. Replays use the original key,
 * even if the server committed immediately before a network failure. */
export function createTableOutbox(campaignId: string, userId: string, transport: Transport) {
  const listeners = new Set<() => void>();
  let view: OutboxView = { items: loadOutbox(campaignId, userId), offline: !transport.online(), persisted: true };
  let controller = new AbortController();
  let delay = 1500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const current = () => !controller.signal.aborted && transport.current();

  function update(patch: Partial<OutboxView>) {
    if (patch.items) patch.persisted = storeOutbox(campaignId, userId, patch.items);
    view = { ...view, ...patch };
    listeners.forEach((notify) => notify());
  }

  function retrySoon() {
    if (!current() || !transport.online() || !view.items.length || view.error || timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
    delay = Math.min(delay * 2, 30_000);
  }

  async function flush(manual = false) {
    const signal = controller.signal;
    if (!current() || view.sending || (view.error && !manual)) return;
    const sent: PendingPost[] = [];
    try {
      while (!signal.aborted && current() && transport.online() && view.items.length > 0) {
        const item = view.items[0]!;
        if (Date.now() - item.queuedAt > outboxMaxAge) {
          update({ error: "This action is over a day old. Remove it and send a fresh one if it still applies." });
          break;
        }
        update({ sending: item.idempotencyKey, offline: false, error: undefined });
        try {
          await transport.send(item, signal);
        } catch (error) {
          if (signal.aborted || !current()) return;
          if (transport.retryable(error)) {
            update({ offline: !transport.online() });
            retrySoon();
          } else {
            update({ error: error instanceof Error ? error.message : "The table could not accept this action." });
          }
          break;
        }
        if (signal.aborted || !current()) return;
        sent.push(item);
        update({ items: view.items.slice(1) });
        delay = 1500;
      }
    } finally {
      if (!signal.aborted && current()) {
        if (view.sending) update({ sending: undefined });
        if (sent.length) transport.reconciled(sent);
      }
    }
  }

  async function post(action: OutboundAction, options: { idempotencyKey: string; signal?: AbortSignal }) {
    if (action.data.campaignId !== campaignId || !current()) throw new Error("The table changed. Reopen chat and try again.");
    const item: PendingPost = { ...action, userId, idempotencyKey: options.idempotencyKey, queuedAt: Date.now() };
    const signal = controller.signal;
    if (transport.online() && !view.items.length) {
      try {
        return await transport.send(item, options.signal ? AbortSignal.any([signal, options.signal]) : signal);
      } catch (error) {
        if (signal.aborted || options.signal?.aborted || !current() || !transport.retryable(error)) throw error;
      }
    }
    if (view.items.some((entry) => entry.idempotencyKey === item.idempotencyKey)) return;
    if (view.items.length >= outboxLimit) throw new Error("Outbox full. Remove a queued action or reconnect before sending.");
    update({ items: [...view.items, item], offline: !transport.online() });
    retrySoon();
  }

  function discard(key: string) {
    if (!current() || view.sending === key) return;
    const isFirst = view.items[0]?.idempotencyKey === key;
    update({ items: view.items.filter((item) => item.idempotencyKey !== key), ...(isFirst ? { error: undefined } : {}) });
    if (isFirst) void flush();
  }

  function connectionChanged() {
    if (!current()) return;
    update({ offline: !transport.online() });
    if (transport.online()) void flush();
  }

  function start() {
    if (controller.signal.aborted) controller = new AbortController();
    connectionChanged();
    return () => {
      controller.abort();
      clearTimeout(timer);
      timer = undefined;
      view = { ...view, sending: undefined };
    };
  }

  return {
    start, post, discard, connectionChanged,
    retry: () => flush(true),
    snapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type TableOutbox = ReturnType<typeof createTableOutbox>;
