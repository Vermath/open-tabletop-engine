import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { chatBodyError } from "./chat-command.js";
import { openOutbox, outboxLimit, outboxMaxAge, validOutboxSeatKey, type OutboundAction, type PendingPost } from "./table-outbox-store.js";

export interface OutboxView {
  items: PendingPost[];
  legacyCount: number;
  offline: boolean;
  persisted: boolean;
  sending?: string;
  direct?: boolean;
  error?: string;
}

interface PostOptions {
  idempotencyKey: string;
  signal?: AbortSignal;
  /** Transfer a saved composer draft only after its tab receipt is durable.
   * The returned function restores it if the server rejects this attempt. */
  takeDraft?(): (() => void) | undefined;
}

interface Transport {
  current(): boolean;
  online(): boolean;
  allowed(item: PendingPost): boolean;
  send(item: PendingPost, signal: AbortSignal): Promise<ChatMessage | DiceRoll>;
  reconciled(items: PendingPost[]): void;
  retryable(error: unknown): boolean;
}

/** A tab can have one active sender per table. Replays use the original key,
 * even if the server committed immediately before a network failure. */
export function createTableOutbox(campaignId: string, userId: string, seatKey: string | undefined, transport: Transport) {
  const listeners = new Set<() => void>();
  const bound = validOutboxSeatKey(seatKey, campaignId, userId);
  const queue = openOutbox(campaignId, userId, seatKey ?? "");
  const legacy = openOutbox(campaignId, userId, bound ? undefined : "");
  let view: OutboxView = {
    items: [...legacy.initial, ...queue.initial], legacyCount: legacy.initial.length,
    offline: !transport.online(), persisted: true,
  };
  let controller = new AbortController();
  let delay = 1500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const current = () => bound && !controller.signal.aborted && transport.current();

  function update(patch: Partial<OutboxView>) {
    view = { ...view, ...patch };
    if (patch.items) view.persisted = view.items.slice(view.legacyCount).every(queue.contains);
    listeners.forEach((notify) => notify());
  }

  // Replacing the page must never auto-submit an explicitly rejected post.
  // Checkpoint before transmission, so even losing storage mid-request leaves
  // the original receipt available for deliberate review.
  function checkpoint(index: number) {
    if (index < view.legacyCount) return legacy.unchanged();
    const item = view.items[index]!;
    if (!queue.contains(item)) return true; // The browser allowed memory only.
    if (item.reviewRequired) return queue.unchanged();
    const items = view.items.slice();
    items[index] = { ...item, reviewRequired: true };
    if (!queue.write(items.slice(view.legacyCount))) return false;
    update({ items });
    return true;
  }

  function remove(index: number, delivered: boolean) {
    const item = view.items[index]!;
    const items = view.items.filter((_, i) => i !== index);
    const old = index < view.legacyCount;
    const legacyCount = view.legacyCount - Number(old);
    const copy = old ? legacy : queue;
    if (!copy.write(old ? items.slice(0, legacyCount) : items.slice(legacyCount)) && copy.contains(item)) {
      // Some storage policies block removal but still allow a saved pause.
      const paused = checkpoint(index);
      update({ error: delivered
        ? "Delivered, but this browser could not clear the saved action. Check storage and remove the copy."
        : paused ? "Could not remove the saved action. It is still queued for review. Check storage and try Remove again."
        : "Could not remove the saved action. It may send after reload. Keep this page open and retry Remove." });
      return false;
    }
    update({ items, legacyCount, ...(index === 0 ? { error: undefined } : {}) });
    return true;
  }

  function retrySoon() {
    if (!current() || !transport.online() || !view.items.length || view.error || timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
    delay = Math.min(delay * 2, 30_000);
  }

  function retryAfterDisconnect(item: PendingPost) {
    update({ offline: !transport.online() });
    if (view.legacyCount || item.reviewRequired) return;
    const items = [item, ...view.items.slice(1)];
    if (queue.write(items) || !queue.contains(item)) {
      update({ items });
      retrySoon();
    }
  }

  async function flush(reviewed?: PendingPost) {
    const signal = controller.signal;
    if (!current() || view.sending || (reviewed && reviewed !== view.items[0])) return;
    const sent: PendingPost[] = [];
    try {
      while (!signal.aborted && current() && transport.online() && view.items.length > 0) {
        const item = view.items[0]!;
        // A deliberate retry covers only the exact first action reviewed.
        if (item !== reviewed && (view.error || view.legacyCount || item.reviewRequired)) break;
        if (Date.now() - item.queuedAt > outboxMaxAge) {
          update({ error: "This action is over a day old. Remove it and send a fresh one if it still applies." });
          break;
        }
        // Preserve older queued text for copying even if the server can't accept it.
        const problem = item.kind === "chat" && chatBodyError(item.data.body);
        if (problem) {
          update({ error: problem + " Copy the text before removing this action." });
          break;
        }
        if (!checkpoint(0)) {
          update({ error: "The saved outbox changed or storage is blocked. Nothing was sent. Check storage and reopen the table." });
          break;
        }
        if (!transport.allowed(item)) {
          update({ error: "This seat no longer has permission for the first action. Review your access before retrying." });
          break;
        }
        update({ sending: item.idempotencyKey, offline: false, error: undefined });
        try {
          await transport.send(item, signal);
        } catch (error) {
          if (signal.aborted || !current()) return;
          if (transport.retryable(error)) {
            retryAfterDisconnect(item);
          } else {
            update({ error: error instanceof Error ? error.message : "The table could not accept this action." });
          }
          break;
        }
        if (signal.aborted || !current()) return;
        sent.push(item);
        if (!remove(0, true)) break;
        delay = 1500;
      }
    } finally {
      if (!signal.aborted && current()) {
        if (view.sending) update({ sending: undefined });
        if (sent.length) transport.reconciled(sent);
      }
    }
  }

  async function post(action: OutboundAction, options: PostOptions) {
    if (action.data.campaignId !== campaignId || !current()) throw new Error("The table changed. Reopen chat and try again.");
    const item: PendingPost = { ...action, userId, idempotencyKey: options.idempotencyKey, queuedAt: Date.now() };
    if (!transport.allowed(item)) throw new Error("This seat no longer has permission for that action.");
    const problem = item.kind === "chat" && chatBodyError(item.data.body);
    if (problem) throw new Error(problem);
    const signal = controller.signal;
    if (transport.online() && !view.items.length) {
      // The host may accept the post just before a reload. Preserve its
      // exact intent and key for review instead of restoring an unsent copy.
      const paused = { ...item, reviewRequired: true as const };
      const checkpointed = !!options.takeDraft && queue.write([paused]);
      let restore: (() => void) | undefined;
      try {
        if (checkpointed) {
          update({ items: [paused], direct: true, sending: item.idempotencyKey });
          restore = options.takeDraft?.();
        }
        const result = await transport.send(item, options.signal ? AbortSignal.any([signal, options.signal]) : signal);
        if (checkpointed && !signal.aborted && current()) remove(0, true);
        return result;
      } catch (error) {
        if (signal.aborted || options.signal?.aborted || !current()) throw error;
        if (!transport.retryable(error)) {
          if (checkpointed && remove(0, false)) restore?.();
          throw error;
        }
        if (checkpointed) {
          retryAfterDisconnect(item);
          return;
        }
      } finally {
        if (checkpointed && !signal.aborted && current()) {
          update({ sending: undefined, direct: undefined });
          if (view.items.length && timer === undefined) void flush();
        }
      }
    }
    if (view.items.some((entry) => entry.idempotencyKey === item.idempotencyKey)) return;
    if (view.items.length >= outboxLimit) throw new Error("Outbox full. Remove a queued action or reconnect before sending.");
    const items = [...view.items, item];
    queue.write(items.slice(view.legacyCount));
    update({ items, offline: !transport.online() });
    retrySoon();
  }

  function discard(key: string) {
    if (!current() || view.sending === key) return;
    const index = view.items.findIndex((item) => item.idempotencyKey === key);
    if (index >= 0 && remove(index, false) && index === 0) void flush();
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
      view = { ...view, sending: undefined, direct: undefined };
    };
  }

  return {
    start, post, discard, connectionChanged,
    retry: (reviewed?: PendingPost) => flush(reviewed),
    snapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type TableOutbox = ReturnType<typeof createTableOutbox>;
