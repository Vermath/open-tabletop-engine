import type { EngineEvent, RealtimePresenceEnvelope } from "@open-tabletop/core";

export interface RealtimeClient {
  campaignId?: string;
  userId?: string;
  sessionId?: string;
  connectedAt?: string;
  lastSeenAt?: string;
  activeSceneId?: string;
  nextSignalAt?: number;
  onRemoved?(): void;
  isOpen?(): boolean;
  presentation?: { id: string; expiresAt: number; handoutId?: string; assetIds: Set<string> };
  send(data: string): void;
  close?(): void;
}

/** The shared event is read-only. Return a new object for any seat-specific change. */
export type RealtimeEventFilter = (event: Readonly<EngineEvent>, client: RealtimeClient) => EngineEvent | undefined;

export type RealtimeHubLifecycleEvent = "connected" | "disconnected" | "revoked" | "send_failure";

export class RealtimeHub {
  private readonly clients = new Set<RealtimeClient>();
  private readonly skipped = new WeakMap<RealtimeClient, { from: number; through: number }>();

  constructor(private readonly observeLifecycle?: (event: RealtimeHubLifecycleEvent) => void) {}

  add(client: RealtimeClient): void {
    const size = this.clients.size;
    this.clients.add(client);
    if (this.clients.size !== size) this.observeLifecycle?.("connected");
  }

  private drop(client: RealtimeClient, event: Exclude<RealtimeHubLifecycleEvent, "connected">): boolean {
    if (!this.clients.delete(client)) return false;
    this.skipped.delete(client);
    this.observeLifecycle?.(event);
    client.onRemoved?.();
    return true;
  }

  remove(client: RealtimeClient): boolean {
    return this.drop(client, "disconnected");
  }

  clientsMatching(input: { campaignId: string; userId?: string }): RealtimeClient[] {
    return [...this.clients].filter((client) => client.campaignId === input.campaignId && (!input.userId || client.userId === input.userId));
  }

  countMatching(input: { campaignId: string; userId?: string }): number {
    let count = 0;
    for (const client of this.clients) {
      if (client.campaignId !== input.campaignId) continue;
      if (input.userId && client.userId !== input.userId) continue;
      count += 1;
    }
    return count;
  }

  disconnectSession(sessionId: string): RealtimeClient[] {
    return this.disconnectWhere((client) => client.sessionId === sessionId);
  }

  disconnectWhere(predicate: (client: RealtimeClient) => boolean): RealtimeClient[] {
    const removed: RealtimeClient[] = [];
    for (const client of this.clients) {
      if (!predicate(client) || !this.drop(client, "revoked")) continue;
      removed.push(client);
      try {
        client.close?.();
      } catch {
        // The socket may already be closing. It has still been removed from
        // the hub, so later broadcasts cannot cross the changed auth scope.
      }
    }
    return removed;
  }

  deliver(client: RealtimeClient, serialized: string) {
    try {
      client.send(serialized);
    } catch {
      // A socket can disappear during a broadcast. Continue to the other seats.
      this.drop(client, "send_failure");
    }
  }

  broadcastPresence(
    envelope: RealtimePresenceEnvelope,
    filter?: (client: RealtimeClient) => boolean,
    project?: (client: RealtimeClient, envelope: RealtimePresenceEnvelope) => RealtimePresenceEnvelope,
  ): void {
    const serialized = JSON.stringify(envelope);
    for (const client of this.clients) {
      if (client.campaignId !== envelope.campaignId || (filter && !filter(client))) continue;
      const visible = project?.(client, envelope) ?? envelope;
      this.deliver(client, visible === envelope ? serialized : JSON.stringify(visible));
    }
  }

  broadcast(event: EngineEvent, filter?: RealtimeEventFilter): void {
    let original: string | undefined;
    for (const client of this.clients) {
      if (client.campaignId === event.campaignId) {
        let filtered = filter ? filter(event, client) : event;
        const sequence = event.sequence;
        if (sequence !== undefined && Number.isSafeInteger(sequence) && sequence > 0) {
          const range = this.skipped.get(client);
          const contiguous = range && range.through + 1 === sequence;
          if (!filtered) {
            // Do not notify a seat when something private happened. Only
            // account for cursors the filter actually withheld on this socket.
            this.skipped.set(client, { from: contiguous ? range.from : sequence, through: sequence });
            continue;
          }
          this.skipped.delete(client);
          if (contiguous && filtered.sequence === sequence) filtered = { ...filtered, filteredFrom: range.from };
        }
        if (!filtered) continue;
        // Authorize every seat before sharing bytes, and never share a projection.
        const serialized = filtered === event ? (original ??= JSON.stringify(event)) : JSON.stringify(filtered);
        this.deliver(client, serialized);
      }
    }
  }
}
