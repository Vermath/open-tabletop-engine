import type { CallCommand, TableSignal } from "@open-tabletop/core";

export const realtimeReconnectInitialDelayMs = 1_000;
export const realtimeReconnectMaxDelayMs = 30_000;
export const realtimePresenceHeartbeatIntervalMs = 15_000;

export type RealtimeUiState = "idle" | "connecting" | "connected" | "reconnecting" | "syncing";

export function realtimeUiLabel(state: RealtimeUiState): "Ready" | "Connecting" | "Connected" | "Reconnecting" | "Syncing" {
  if (state === "connecting") return "Connecting";
  if (state === "connected") return "Connected";
  if (state === "reconnecting") return "Reconnecting";
  if (state === "syncing") return "Syncing";
  return "Ready";
}

export interface RealtimeOpenContext {
  /** True whenever this socket was created after the connection's first socket attempt. */
  reconnected: boolean;
  dismissPresentation(id: string): void;
  sendSignal(signal: TableSignal): boolean;
  sendCall(command: CallCommand): boolean;
}

export interface RealtimeConnectionIdentityInput {
  blankCanvasDemoOpen: boolean;
  campaignId: string;
  sessionToken: string;
  userId: string;
  sessionEpoch: number;
  sceneId?: string;
}

export interface RealtimeSocketLike {
  binaryType?: BinaryType;
  readonly readyState?: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  send: (data: string) => void;
  close: () => void;
}

type RealtimeTimerId = ReturnType<typeof globalThis.setTimeout>;

export interface StartRealtimeConnectionOptions {
  apiBase: string;
  origin: string;
  campaignId: string;
  sessionToken: string;
  socketFactory?: (url: string, protocols: string[]) => RealtimeSocketLike;
  scheduleTimeout?: (callback: () => void, delayMs: number) => RealtimeTimerId;
  clearScheduledTimeout?: (timerId: RealtimeTimerId) => void;
  activeSceneId?: () => string | undefined;
  heartbeatIntervalMs?: number;
  onMessage: (data: unknown) => void;
  onOpen?: (context: RealtimeOpenContext) => void;
  onUnavailable?: () => void;
  onReconnectScheduled?: (delayMs: number) => void;
}

export function realtimeConnectionIdentity(input: RealtimeConnectionIdentityInput): string | null {
  if (input.blankCanvasDemoOpen || !input.campaignId || !input.sessionToken || !input.userId) return null;
  return `${input.campaignId}:${input.userId}:${input.sessionEpoch}:${input.sessionToken}`;
}

export function realtimeReconnectDelayMs(attempt: number): number {
  return Math.min(realtimeReconnectMaxDelayMs, realtimeReconnectInitialDelayMs * 2 ** Math.max(0, attempt));
}

export function realtimeWebSocketUrl(input: { apiBase: string; origin: string; campaignId: string }): string {
  const base = (input.apiBase || input.origin).replace(/\/$/, "");
  return `${base.replace(/^http/, "ws")}/api/v1/realtime?campaignId=${encodeURIComponent(input.campaignId)}`;
}

export function startRealtimeConnection(options: StartRealtimeConnectionOptions): () => void {
  const socketFactory = options.socketFactory ?? ((url, protocols) => new WebSocket(url, protocols) as unknown as RealtimeSocketLike);
  const scheduleTimeout = options.scheduleTimeout ?? ((callback, delayMs) => globalThis.setTimeout(callback, delayMs));
  const clearScheduledTimeout = options.clearScheduledTimeout ?? ((timerId) => globalThis.clearTimeout(timerId));
  let stopped = false;
  let socket: RealtimeSocketLike | null = null;
  let reconnectTimer: RealtimeTimerId | null = null;
  let heartbeatTimer: RealtimeTimerId | null = null;
  let reconnectAttempt = 0;
  let socketAttempt = 0;

  function clearReconnectTimer() {
    if (reconnectTimer === null) return;
    clearScheduledTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  function clearHeartbeatTimer() {
    if (heartbeatTimer === null) return;
    clearScheduledTimeout(heartbeatTimer);
    heartbeatTimer = null;
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer !== null) return;
    const delayMs = realtimeReconnectDelayMs(reconnectAttempt);
    reconnectAttempt += 1;
    options.onReconnectScheduled?.(delayMs);
    reconnectTimer = scheduleTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delayMs);
  }

  function connect() {
    if (stopped) return;
    const reconnected = socketAttempt > 0;
    socketAttempt += 1;
    const url = realtimeWebSocketUrl({ apiBase: options.apiBase, origin: options.origin, campaignId: options.campaignId });
    const protocols = ["otte.v1", `otte.auth.${options.sessionToken}`];
    try {
      socket = socketFactory(url, protocols);
    } catch {
      options.onUnavailable?.();
      scheduleReconnect();
      return;
    }

    const currentSocket = socket;
    // Older relays send all WebSocket payloads as binary. Decode in order,
    // before any later presence, call or table event can reach the handlers.
    if ("binaryType" in currentSocket) currentSocket.binaryType = "arraybuffer";
    let reconnectScheduledForSocket = false;
    const scheduleReconnectForCurrentSocket = () => {
      if (stopped || reconnectScheduledForSocket) return;
      reconnectScheduledForSocket = true;
      clearHeartbeatTimer();
      if (socket === currentSocket) socket = null;
      options.onUnavailable?.();
      scheduleReconnect();
    };
    const send = (message: object) => {
      if (stopped || socket !== currentSocket || reconnectScheduledForSocket) return false;
      // WebSocket.send silently discards messages while closing. A queued
      // frame can delay onclose until the network returns. Let the existing
      // heartbeat (or any earlier send) start recovery without waiting for it.
      if (currentSocket.readyState !== undefined && currentSocket.readyState !== WebSocket.OPEN) {
        scheduleReconnectForCurrentSocket();
        return false;
      }
      try {
        currentSocket.send(JSON.stringify(message));
        return true;
      } catch {
        scheduleReconnectForCurrentSocket();
        currentSocket.close();
        return false;
      }
    };
    let unansweredHeartbeats = 0;
    const sendPresenceHeartbeat = (): boolean => {
      // The API broadcasts each presence heartbeat back to the sender, even
      // at an empty table. An OPEN socket can silently stall across a network
      // change. Tolerate a delayed reply and count any inbound frame as life.
      if (unansweredHeartbeats >= 2) {
        scheduleReconnectForCurrentSocket();
        currentSocket.close();
        return false;
      }
      unansweredHeartbeats += 1;
      if (!send({ type: "presence.heartbeat", sceneId: options.activeSceneId?.() })) return false;
      heartbeatTimer = scheduleTimeout(sendPresenceHeartbeat, options.heartbeatIntervalMs ?? realtimePresenceHeartbeatIntervalMs);
      return true;
    };

    currentSocket.onopen = () => {
      // A failed socket can still dispatch a late open in some runtimes. Never
      // let that stale transport supersede the current connection attempt.
      if (stopped || socket !== currentSocket || reconnectScheduledForSocket) return;
      reconnectAttempt = 0;
      clearHeartbeatTimer();
      if (!sendPresenceHeartbeat()) return;
      options.onOpen?.({
        reconnected,
        dismissPresentation(id) { send({ type: "presentation.dismiss", id }); },
        sendSignal: (signal) => send({ type: "table.signal", signal }),
        sendCall: (command) => send({ type: "table.call", command }),
      });
    };
    currentSocket.onmessage = (event) => {
      // Error/close can be followed by queued messages from that transport.
      // Only the socket that still owns the active attempt may update state.
      if (stopped || socket !== currentSocket || reconnectScheduledForSocket) return;
      unansweredHeartbeats = 0;
      let data = event.data;
      if (data instanceof ArrayBuffer) {
        try {
          data = new TextDecoder("utf-8", { fatal: true }).decode(data);
        } catch {
          scheduleReconnectForCurrentSocket();
          currentSocket.close();
          return;
        }
      }
      options.onMessage(data);
    };
    currentSocket.onerror = () => {
      scheduleReconnectForCurrentSocket();
      currentSocket.close();
    };
    currentSocket.onclose = () => {
      scheduleReconnectForCurrentSocket();
    };
  }

  connect();

  return () => {
    stopped = true;
    clearReconnectTimer();
    clearHeartbeatTimer();
    const activeSocket = socket;
    socket = null;
    if (!activeSocket) return;
    activeSocket.onopen = null;
    activeSocket.onmessage = null;
    activeSocket.onerror = null;
    activeSocket.onclose = null;
    activeSocket.close();
  };
}
