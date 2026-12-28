import { Buffer } from "node:buffer";
import type { IncomingMessage } from "node:http";
import WebSocket, { type ClientOptions } from "ws";
import { isRelayAppShell, mountedAppShell, mountedRequestHeaders, mountedResponseHeaders, verifiedRelayMount, type RelayMount } from "./relay-mount.js";
import { InvalidWebSocketMessageError, normalizeWebSocketCloseCode, parseTunnelFrameText, serializeTunnelFrame, tunnelFrameSchemaVersion, type TunnelFrame, type TunnelHeaders } from "@open-tabletop/tunnel-protocol";

export interface RelayTunnelSessionOptions {
  relayBaseUrl: string;
  localWebBaseUrl: string;
  /** Keeps the public address between shares and restarts. Without it, every share gets a new address. */
  addressStore?: RelayAddressStore;
  /** Vouches for the relay's player identity on the loopback hop. */
  clientProof?: (clientId: string) => string;
  log?: (message: string) => void;
  relayWebSocketFactory?: (url: URL, options: ClientOptions) => WebSocket;
}

export interface RelayTunnelSessionStatus {
  state: "starting" | "connected" | "reconnecting" | "error" | "stopped";
  relayBaseUrl: string;
  /** When the current connection opened, or when it was lost while reconnecting. */
  since?: string;
  /** The saved address was no longer available, so earlier links stopped working. */
  addressChanged?: boolean;
  tableSlug?: string;
  publicUrl?: string;
  lastError?: string;
}

export interface RelayTableResponse {
  slug: string;
  hostToken: string;
  publicUrl: string;
  expiresAt: string;
}

export interface RelayAddressStore {
  load(): Promise<RelayTableResponse | undefined>;
  save(table: RelayTableResponse): Promise<void>;
  clear(): Promise<void>;
}

interface PendingHttpRequest {
  method: string;
  path: string;
  headers: TunnelHeaders;
  chunks: Buffer[];
  bytes: number;
}

interface LocalWebSocketTunnel {
  socket: WebSocket;
  queuedMessages: Array<Buffer | string>;
  queuedBytes: number;
}

export const relayHttpResponseFrameBytes = 256 * 1024;
export const relayHttpResponseMaxBytes = 64 * 1024 * 1024;
export const relayHttpRequestMaxBytes = 8 * 1024 * 1024;
export const relayBufferedHttpRequestMaxBytes = 64 * 1024 * 1024;
export const relayWebSocketMessageMaxBytes = 1024 * 1024;
export const relayHostFrameMaxBytes = 12 * 1024 * 1024;
const relayPendingHttpRequestMax = 64;
const relayStartTimeoutMs = 15_000;
export const relayHeartbeatMs = 25_000;
export const relaySilenceMs = 70_000;
export const relayReconnectDelaysMs = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000] as const;
const localWebSocketOpenQueueMaxMessages = 64;
const localWebSocketOpenQueueMaxBytes = 1024 * 1024;
const webSocketText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const rejectedAddress = new Set(["unknown_table", "table_expired", "bad_host_token", "bad_table_slug"]);

async function refusalCode(response: IncomingMessage): Promise<string> {
  let body = "";
  try {
    for await (const chunk of response) {
      body += String(chunk);
      if (body.length > 4_096) break;
    }
    const { error } = JSON.parse(body) as { error?: unknown };
    return typeof error === "string" ? error : "";
  } catch {
    return "";
  }
}

/** The relay answered, and will keep refusing this address. */
class RelayAddressRejected extends Error {}

export class RelayTunnelSession {
  private table: RelayTableResponse | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private relayHeardAt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;
  private relaySendsClientId = false;
  private relaySocket: WebSocket | null = null;
  private mount?: RelayMount;
  private readonly pendingHttpRequests = new Map<string, PendingHttpRequest>();
  private bufferedHttpRequestBytes = 0;
  private readonly activeHttpForwards = new Map<string, AbortController>();
  private readonly localSockets = new Map<string, LocalWebSocketTunnel>();
  private statusValue: RelayTunnelSessionStatus;
  private stopRequested = false;
  private startAbortController: AbortController | undefined;
  private startOperation: Promise<RelayTunnelSessionStatus> | undefined;
  private stopOperation: Promise<void> | undefined;

  constructor(private readonly options: RelayTunnelSessionOptions) {
    this.statusValue = { state: "starting", relayBaseUrl: normalizeBaseUrl(options.relayBaseUrl) };
  }

  status(): RelayTunnelSessionStatus {
    return { ...this.statusValue };
  }

  async start(): Promise<RelayTunnelSessionStatus> {
    if (this.stopOperation) await this.stopOperation;
    const previousStart = this.startOperation;
    if (previousStart) {
      if (!this.stopRequested) throw new Error("Desktop sharing is already starting");
      await previousStart.catch(() => undefined);
      if (this.startOperation === previousStart) this.startOperation = undefined;
    }
    if (this.statusValue.state === "connected") return this.status();
    const operation = this.performStart();
    this.startOperation = operation;
    try {
      return await operation;
    } finally {
      if (this.startOperation === operation) this.startOperation = undefined;
    }
  }

  private async performStart(): Promise<RelayTunnelSessionStatus> {
    this.stopRequested = false;
    const abortController = new AbortController();
    this.startAbortController = abortController;
    const timeout = setTimeout(() => abortController.abort(), relayStartTimeoutMs);
    try {
      const saved = await this.options.addressStore?.load().catch(() => undefined);
      await this.connect(saved, abortController.signal);
      return this.status();
    } catch (error) {
      const lastError = errorMessage(error);
      const stoppedByCaller = this.stopRequested;
      await this.stop().catch(() => undefined);
      if (!stoppedByCaller) this.statusValue = { ...this.statusValue, state: "error", lastError };
      throw error;
    } finally {
      clearTimeout(timeout);
      if (this.startAbortController === abortController) this.startAbortController = undefined;
    }
  }

  /** Reuse the saved address. Replace it only when the relay says it is gone. */
  private async connect(saved: RelayTableResponse | undefined, signal: AbortSignal): Promise<void> {
    const stopped = () => {
      if (this.stopRequested) throw new Error("Desktop sharing was stopped before the relay connected");
    };
    if (saved) {
      try {
        this.publish(saved);
        await this.connectHostSocket(saved, signal);
        stopped();
        return await this.connected(saved);
      } catch (error) {
        stopped();
        if (!(error instanceof RelayAddressRejected)) throw error;
        await this.options.addressStore?.clear();
      }
    }
    const table = await this.createTable(signal);
    stopped();
    this.publish(table);
    await this.connectHostSocket(table, signal);
    stopped();
    await this.connected(table, Boolean(saved));
  }

  private publish(table: RelayTableResponse): void {
    this.mount = verifiedRelayMount(this.options, table);
    this.table = table;
    this.statusValue = {
      ...this.statusValue,
      state: this.statusValue.state === "reconnecting" ? "reconnecting" : "starting",
      relayBaseUrl: normalizeBaseUrl(this.options.relayBaseUrl),
      tableSlug: table.slug,
      publicUrl: table.publicUrl
    };
  }

  private async connected(table: RelayTableResponse, addressChanged = false): Promise<void> {
    // The relay may have moved the table to its own origin since it was saved.
    const current = this.table?.slug === table.slug ? this.table : table;
    this.reconnectAttempt = 0;
    const { lastError: _lastError, ...status } = this.statusValue;
    addressChanged ||= status.addressChanged === true;
    this.statusValue = { ...status, state: "connected", since: new Date().toISOString(), ...(addressChanged && { addressChanged }) };
    this.watchRelay();
    await this.options.addressStore?.save(current).catch((error) => {
      this.options.log?.(`The table address could not be saved: ${errorMessage(error)}`);
    });
  }

  /** Protocol pings also detect a relay that disappeared without closing, for example after sleep. */
  private watchRelay(): void {
    clearInterval(this.heartbeat);
    this.relayHeardAt = Date.now();
    this.heartbeat = setInterval(() => this.checkConnection(), relayHeartbeatMs);
  }

  /** Call after the computer wakes so players do not wait for the next heartbeat. */
  checkConnection(): void {
    if (this.stopRequested) return;
    if (this.statusValue.state === "reconnecting") {
      if (this.reconnectTimer) this.scheduleReconnect(0);
      return;
    }
    const socket = this.relaySocket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (Date.now() - this.relayHeardAt >= relaySilenceMs) {
      socket.terminate();
      return;
    }
    socket.ping?.();
    // Older relays renew the address only when they hear from the host.
    this.sendFrame({ type: "control.ping", sentAt: new Date().toISOString() });
  }

  private scheduleReconnect(delay: number = relayReconnectDelaysMs[Math.min(this.reconnectAttempt, relayReconnectDelaysMs.length - 1)]!): void {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.reconnect();
    }, delay);
  }

  private async reconnect(): Promise<void> {
    if (this.stopRequested || this.statusValue.state !== "reconnecting") return;
    this.reconnectAttempt += 1;
    const abortController = new AbortController();
    this.startAbortController = abortController;
    const timeout = setTimeout(() => abortController.abort(), relayStartTimeoutMs);
    try {
      await this.connect(this.table, abortController.signal);
    } catch (error) {
      if (this.stopRequested) return;
      this.options.log?.(`Reconnecting to the relay failed: ${errorMessage(error)}`);
      this.dropRelaySocket();
      this.statusValue = { ...this.statusValue, state: "reconnecting", lastError: errorMessage(error) };
      this.scheduleReconnect();
    } finally {
      clearTimeout(timeout);
      if (this.startAbortController === abortController) this.startAbortController = undefined;
    }
  }

  private dropRelaySocket(): void {
    const socket = this.relaySocket;
    this.relaySocket = null;
    if (socket && socket.readyState !== WebSocket.CLOSED) socket.terminate();
  }

  private connectionLost(reason: string): void {
    clearInterval(this.heartbeat);
    this.abortActiveHttpForwards(reason);
    this.clearPendingHttpRequests();
    for (const local of this.localSockets.values()) local.socket.close(1011, reason);
    this.localSockets.clear();
    if (this.stopRequested || this.statusValue.state !== "connected") return;
    this.statusValue = { ...this.statusValue, state: "reconnecting", since: new Date().toISOString() };
    this.scheduleReconnect();
  }

  /** Permanently retire the current address. The next share creates a new one. */
  async retireAddress(): Promise<void> {
    const table = this.table ?? await this.options.addressStore?.load().catch(() => undefined);
    await this.stop();
    if (table) {
      const response = await fetch(`${normalizeBaseUrl(this.options.relayBaseUrl)}/v1/tables/${table.slug}`, {
        method: "DELETE", headers: { authorization: `Bearer ${table.hostToken}` }, signal: AbortSignal.timeout(relayStartTimeoutMs)
      });
      // An unknown or expired address is already gone.
      if (!response.ok && ![401, 404, 410].includes(response.status)) throw new Error(`The relay could not retire this address (${response.status}). Try again.`);
    }
    await this.options.addressStore?.clear();
    this.table = undefined;
    this.statusValue = { state: "stopped", relayBaseUrl: normalizeBaseUrl(this.options.relayBaseUrl) };
  }

  async stop(): Promise<void> {
    this.stopRequested = true;
    this.startAbortController?.abort();
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    clearInterval(this.heartbeat);
    this.statusValue = { ...this.statusValue, state: "stopped", addressChanged: undefined, since: undefined };
    const existing = this.stopOperation;
    if (existing) return existing;
    const operation = this.performStop();
    this.stopOperation = operation;
    try {
      await operation;
    } finally {
      if (this.stopOperation === operation) this.stopOperation = undefined;
    }
  }

  private async performStop(): Promise<void> {
    this.mount = undefined;
    this.abortActiveHttpForwards("Desktop sharing stopped");
    for (const local of this.localSockets.values()) {
      if (local.socket.readyState === WebSocket.OPEN) local.socket.close(1000, "Desktop sharing stopped");
      else if (local.socket.readyState !== WebSocket.CLOSED) local.socket.terminate();
    }
    this.localSockets.clear();
    this.clearPendingHttpRequests();
    const socket = this.relaySocket;
    this.relaySocket = null;
    if (socket?.readyState === WebSocket.OPEN) {
      await new Promise<void>((resolve) => {
        let settled = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timeout) clearTimeout(timeout);
          resolve();
        };
        socket.once("close", finish);
        socket.close(1000, "Desktop sharing stopped");
        timeout = setTimeout(() => {
          if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
          finish();
        }, 500);
      });
    } else if (socket && socket.readyState !== WebSocket.CLOSED) {
      socket.terminate();
    }
  }

  private async createTable(signal: AbortSignal): Promise<RelayTableResponse> {
    const response = await fetch(`${normalizeBaseUrl(this.options.relayBaseUrl)}/v1/tables`, { method: "POST", signal });
    if (!response.ok) throw new Error(`Relay table creation failed with ${response.status}`);
    return (await response.json()) as RelayTableResponse;
  }

  private async connectHostSocket(table: RelayTableResponse, signal: AbortSignal): Promise<void> {
    const socketUrl = new URL(`${normalizeBaseUrl(this.options.relayBaseUrl)}/v1/hosts/${table.slug}`);
    socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
    const socketOptions = relayHostWebSocketOptions(table.hostToken);
    const socket = this.options.relayWebSocketFactory?.(socketUrl, socketOptions) ?? new WebSocket(socketUrl, socketOptions);
    this.relaySocket = socket;
    const heard = () => { if (this.relaySocket === socket) this.relayHeardAt = Date.now(); };
    socket.on("pong", heard);
    socket.on("ping", heard);
    socket.on("upgrade", (response: { headers: Record<string, string | string[] | undefined> }) => {
      if (this.relaySocket !== socket) return;
      this.relaySendsClientId = response.headers["x-otte-relay-client-id"] === "1";
      const publicUrl = response.headers["x-otte-public-url"];
      if (typeof publicUrl === "string" && publicUrl !== table.publicUrl) {
        try {
          this.publish({ ...table, publicUrl });
        } catch (error) {
          this.options.log?.(`Ignored a relay address: ${errorMessage(error)}`);
        }
      }
    });
    socket.on("message", (data) => {
      if (this.relaySocket !== socket || this.stopRequested) return;
      heard();
      this.handleRelayMessage(data).catch((error) => this.fail(`Tunnel frame failed: ${errorMessage(error)}`));
    });
    socket.on("error", (error) => {
      if (this.relaySocket !== socket || this.stopRequested) return;
      // A close event always follows and decides whether to reconnect.
      this.options.log?.(`Relay socket failed: ${errorMessage(error)}`);
    });
    socket.on("close", () => {
      if (this.relaySocket !== socket) return;
      this.relaySocket = null;
      this.connectionLost("Relay disconnected");
    });
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        socket.off("open", onOpen);
        socket.off("error", onError);
        socket.off("unexpected-response", onRefused);
        socket.off("close", onClose);
        signal.removeEventListener("abort", onAbort);
      };
      const settle = (callback: () => void) => {
        cleanup();
        callback();
      };
      const onOpen = () => settle(resolve);
      const onError = (error: Error) => settle(() => reject(error));
      const onRefused = (_request: unknown, response: IncomingMessage) => {
        void refusalCode(response).then((code) => {
          const status = response.statusCode ?? 0;
          // A proxy or a deploy can also answer 404. Give up the address only
          // when the relay itself says that this table is gone.
          settle(() => reject(rejectedAddress.has(code)
            ? new RelayAddressRejected(`The relay no longer has this table address (${code})`)
            : new Error(`The relay refused the connection (${status})`)));
          socket.terminate();
        });
      };
      const onClose = () => settle(() => reject(new Error("Relay socket closed before the host connection opened")));
      const onAbort = () => settle(() => reject(new Error("Relay connection attempt timed out or was stopped")));
      socket.once("open", onOpen);
      socket.once("error", onError);
      socket.once("unexpected-response", onRefused);
      socket.once("close", onClose);
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
    this.sendFrame({
      type: "host.hello",
      protocolVersion: tunnelFrameSchemaVersion,
      tableSlug: table.slug,
      hostToken: table.hostToken
    });
  }

  private async handleRelayMessage(data: WebSocket.RawData): Promise<void> {
    let frame: TunnelFrame;
    try {
      frame = parseTunnelFrameText(rawDataToBuffer(data).toString("utf8"));
    } catch (error) {
      if (error instanceof InvalidWebSocketMessageError) {
        return this.closeLocalWebSocket(error.socketId, 1002, "Invalid WebSocket message frame");
      }
      throw error;
    }
    switch (frame.type) {
      case "http.request":
        if (this.pendingHttpRequests.has(frame.requestId)) return;
        if (this.pendingHttpRequests.size + this.activeHttpForwards.size >= relayPendingHttpRequestMax) {
          this.sendHttpError(frame.requestId, 429, "desktop_tunnel_too_many_requests", "Too many pending tunneled requests");
          return;
        }
        this.pendingHttpRequests.set(frame.requestId, { method: frame.method, path: frame.path, headers: frame.headers, chunks: [], bytes: 0 });
        return;
      case "http.body": {
        const request = this.pendingHttpRequests.get(frame.requestId);
        if (!request) return;
        const chunk = Buffer.from(frame.bodyBase64, "base64");
        if (request.bytes + chunk.byteLength > relayHttpRequestMaxBytes) {
          this.takePendingHttpRequest(frame.requestId);
          this.sendHttpError(frame.requestId, 413, "desktop_tunnel_request_too_large", `Relay request exceeds ${relayHttpRequestMaxBytes} bytes`);
          return;
        }
        if (this.bufferedHttpRequestBytes + chunk.byteLength > relayBufferedHttpRequestMaxBytes) {
          this.takePendingHttpRequest(frame.requestId);
          this.sendHttpError(frame.requestId, 429, "desktop_tunnel_request_buffer_full", "Desktop tunnel request buffer is full");
          return;
        }
        request.chunks.push(chunk);
        request.bytes += chunk.byteLength;
        this.bufferedHttpRequestBytes += chunk.byteLength;
        return;
      }
      case "http.end":
        await this.forwardHttpRequest(frame.requestId);
        return;
      case "ws.open":
        this.openLocalWebSocket(frame);
        return;
      case "ws.message":
        this.sendLocalWebSocketMessage(frame);
        return;
      case "ws.close":
        this.localSockets.get(frame.socketId)?.socket.close(frame.code ?? 1000, frame.reason);
        this.localSockets.delete(frame.socketId);
        return;
      case "control.ping":
        this.sendFrame({ type: "control.ping", sentAt: new Date().toISOString() });
        return;
      default:
        return;
    }
  }

  private async forwardHttpRequest(requestId: string): Promise<void> {
    const request = this.takePendingHttpRequest(requestId, false);
    if (!request) return;
    const relaySocket = this.relaySocket;
    if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) {
      this.releaseBufferedHttpRequestBytes(request.bytes);
      return;
    }
    const abortController = new AbortController();
    this.activeHttpForwards.set(requestId, abortController);
    try {
      const mount = this.mount;
      const incoming = mount && this.identified(mountedRequestHeaders(mount, request.headers));
      if (!mount || !incoming) {
        this.sendHttpError(requestId, 403, "origin_rejected", "Request origin is unavailable for this table");
        return;
      }
      const body = request.chunks.length > 0 ? Buffer.concat(request.chunks) : undefined;
      request.chunks = [];
      const { response, headers } = await fetchMountedTable(
        mount, request.path, request.method, incoming, body, abortController.signal
      );
      await this.sendFrameAsync({ type: "http.response", requestId, status: response.status, headers }, relaySocket);
      await streamResponseBodyChunks(response, async (chunk) => {
        for (const frameChunk of chunkBufferForTunnel(chunk)) {
          await this.sendFrameAsync({ type: "http.body", requestId, bodyBase64: frameChunk.toString("base64") }, relaySocket);
        }
      }, relayHttpResponseMaxBytes, abortController.signal);
      await this.sendFrameAsync({ type: "http.end", requestId }, relaySocket);
    } catch (error) {
      if (!abortController.signal.aborted && this.relaySocket === relaySocket && relaySocket.readyState === WebSocket.OPEN) {
        await this.sendFrameAsync({
          type: "http.error",
          requestId,
          status: 502,
          code: "desktop_tunnel_bad_gateway",
          message: errorMessage(error)
        }, relaySocket).catch(() => undefined);
      }
    } finally {
      this.releaseBufferedHttpRequestBytes(request.bytes);
      if (this.activeHttpForwards.get(requestId) === abortController) this.activeHttpForwards.delete(requestId);
    }
  }

  /** Players share this computer's loopback address, so sign-in limits need the relay's identity instead. */
  private identified(headers: TunnelHeaders | undefined): TunnelHeaders | undefined {
    if (!headers) return;
    const { [relayClientHeader]: clientId, [relayClientProofHeader]: _untrusted, ...rest } = headers;
    const proof = this.relaySendsClientId && clientId && /^[A-Za-z0-9_-]{16,64}$/.test(clientId) ? this.options.clientProof?.(clientId) : undefined;
    return proof ? { ...rest, [relayClientHeader]: clientId!, [relayClientProofHeader]: proof } : rest;
  }

  private openLocalWebSocket(frame: Extract<TunnelFrame, { type: "ws.open" }>): void {
    if (this.localSockets.has(frame.socketId)) {
      this.sendFrame({ type: "ws.close", socketId: frame.socketId, code: 1008, reason: "Duplicate tunnel socket id" });
      return;
    }
    const target = new URL(frame.path, this.options.localWebBaseUrl);
    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    const protocols = localWebSocketProtocols(frame.headers);
    const incoming = this.mount && this.identified(mountedRequestHeaders(this.mount, frame.headers));
    if (!incoming) {
      this.sendFrame({ type: "ws.close", socketId: frame.socketId, code: 1008, reason: "Origin unavailable for this table" });
      return;
    }
    const headers = localRequestHeaders(incoming);
    const localSocketOptions = localWebSocketClientOptions(headers);
    const localSocket = protocols.length > 0 ? new WebSocket(target, protocols, localSocketOptions) : new WebSocket(target, localSocketOptions);
    const local: LocalWebSocketTunnel = { socket: localSocket, queuedMessages: [], queuedBytes: 0 };
    this.localSockets.set(frame.socketId, local);
    localSocket.on("open", () => {
      if (this.localSockets.get(frame.socketId)?.socket !== localSocket) return;
      const queued = local.queuedMessages.splice(0);
      local.queuedBytes = 0;
      try {
        for (const body of queued) {
          if (localSocket.readyState !== WebSocket.OPEN) break;
          localSocket.send(body);
        }
      } catch (error) {
        this.closeLocalWebSocket(frame.socketId, 1011, boundedWebSocketCloseReason(errorMessage(error)));
      }
    });
    localSocket.on("message", (data, isBinary) => {
      if (this.localSockets.get(frame.socketId)?.socket !== localSocket) return;
      let body: Buffer;
      try {
        body = localWebSocketMessageBuffer(data);
      } catch {
        this.closeLocalWebSocket(frame.socketId, 1009, "Desktop backend WebSocket message is too large");
        return;
      }
      // ws delivers text as buffers too. An absent hint keeps the legacy binary envelope.
      this.sendFrame({ type: "ws.message", socketId: frame.socketId, bodyBase64: body.toString("base64"), ...(isBinary === false && { text: true }) });
    });
    localSocket.on("close", (code, reason) => {
      if (this.localSockets.get(frame.socketId)?.socket !== localSocket) return;
      this.localSockets.delete(frame.socketId);
      this.sendFrame({ type: "ws.close", socketId: frame.socketId, code: normalizeWebSocketCloseCode(code), reason: reason.toString("utf8") });
    });
    localSocket.on("error", (error) => {
      if (this.localSockets.get(frame.socketId)?.socket !== localSocket) return;
      this.closeLocalWebSocket(frame.socketId, 1011, boundedWebSocketCloseReason(errorMessage(error)));
    });
  }

  private sendLocalWebSocketMessage({ socketId, bodyBase64, text }: Extract<TunnelFrame, { type: "ws.message" }>): void {
    const local = this.localSockets.get(socketId);
    if (!local) return;
    const body = Buffer.from(bodyBase64, "base64");
    if (body.byteLength > relayWebSocketMessageMaxBytes) {
      return this.closeLocalWebSocket(socketId, 1009, "Relay client message is too large");
    }
    let payload: string | Buffer = body;
    if (text) {
      try {
        payload = webSocketText.decode(body);
      } catch {
        return this.closeLocalWebSocket(socketId, 1007, "Invalid WebSocket text");
      }
    }
    if (local.socket.readyState === WebSocket.OPEN) {
      try {
        local.socket.send(payload);
      } catch (error) {
        this.closeLocalWebSocket(socketId, 1011, boundedWebSocketCloseReason(errorMessage(error)));
      }
      return;
    }
    if (local.socket.readyState !== WebSocket.CONNECTING) {
      this.closeLocalWebSocket(socketId, 1011, "Desktop backend WebSocket is not open");
      return;
    }
    if (local.queuedMessages.length >= localWebSocketOpenQueueMaxMessages || local.queuedBytes + body.byteLength > localWebSocketOpenQueueMaxBytes) {
      this.closeLocalWebSocket(socketId, 1013, "Desktop backend WebSocket opened too slowly");
      return;
    }
    local.queuedMessages.push(payload);
    local.queuedBytes += body.byteLength;
  }

  private closeLocalWebSocket(socketId: string, code: number, reason: string): void {
    const local = this.localSockets.get(socketId);
    if (!local) return;
    this.localSockets.delete(socketId);
    const safeCode = normalizeWebSocketCloseCode(code);
    local.socket.close(safeCode, reason);
    this.sendFrame({ type: "ws.close", socketId, code: safeCode, reason });
  }

  private sendFrame(frame: TunnelFrame): void {
    if (this.relaySocket?.readyState !== WebSocket.OPEN) return;
    this.relaySocket.send(serializeTunnelFrame(frame));
  }

  private async sendFrameAsync(frame: TunnelFrame, socket: WebSocket): Promise<void> {
    if (this.relaySocket !== socket || socket.readyState !== WebSocket.OPEN) throw new Error("Relay socket is not connected");
    const serialized = serializeTunnelFrame(frame);
    await new Promise<void>((resolve, reject) => {
      socket.send(serialized, (error) => error ? reject(error) : resolve());
    });
  }

  private sendHttpError(requestId: string, status: number, error: string, message: string): void {
    this.sendFrame({ type: "http.error", requestId, status, code: error, message });
  }

  private takePendingHttpRequest(requestId: string, releaseBuffered = true): PendingHttpRequest | undefined {
    const request = this.pendingHttpRequests.get(requestId);
    if (!request) return undefined;
    this.pendingHttpRequests.delete(requestId);
    if (releaseBuffered) this.releaseBufferedHttpRequestBytes(request.bytes);
    return request;
  }

  private clearPendingHttpRequests(): void {
    const pendingBytes = [...this.pendingHttpRequests.values()].reduce((sum, request) => sum + request.bytes, 0);
    this.pendingHttpRequests.clear();
    this.releaseBufferedHttpRequestBytes(pendingBytes);
  }

  private abortActiveHttpForwards(reason: string): void {
    for (const controller of this.activeHttpForwards.values()) controller.abort(new Error(reason));
  }

  private releaseBufferedHttpRequestBytes(bytes: number): void {
    this.bufferedHttpRequestBytes = Math.max(0, this.bufferedHttpRequestBytes - bytes);
  }

  private fail(message: string): void {
    this.options.log?.(message);
    this.statusValue = { ...this.statusValue, lastError: message };
    // The stream can no longer be trusted. Start a clean connection.
    this.relaySocket?.terminate();
  }
}

export const relayClientHeader = "x-otte-relay-client";
export const relayClientProofHeader = "x-otte-relay-client-proof";

export function relayHostWebSocketOptions(hostToken: string): ClientOptions {
  return { headers: { authorization: `Bearer ${hostToken}` }, maxPayload: relayHostFrameMaxBytes };
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

export function withInviteToken(publicUrl: string, inviteToken?: string): string {
  if (inviteToken === undefined || inviteToken === "") return publicUrl;
  if (typeof inviteToken !== "string" || !/^oti_[a-zA-Z0-9_-]{1,128}$/.test(inviteToken)) throw new Error("Invalid invitation");
  const url = new URL(`${publicUrl.replace(/\/+$/, "")}/join`);
  url.searchParams.set("invite", inviteToken);
  return url.toString();
}

export function localRequestHeaders(headers: TunnelHeaders): TunnelHeaders {
  const clean: TunnelHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (["connection", "content-length", "host", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"].includes(lower) || lower.startsWith("sec-websocket-")) continue;
    clean[lower] = value;
  }
  return clean;
}

/** The relay and Cloudflare use the same scoped cookies, redirects and app shell. */
export async function fetchMountedTable(
  mount: RelayMount, path: string, method: string, incoming: TunnelHeaders,
  body: BodyInit | undefined, signal: AbortSignal
) {
  // Node fetch decodes compressed bodies but retains the wire headers. Keep the
  // loopback hop uncompressed and let the public host negotiate with the browser.
  const options = localHttpRequestOptions(method, incoming, body, signal);
  const requestHeaders = new Headers(options.headers);
  requestHeaders.set("accept-encoding", "identity");
  let response = await fetch(new URL(path, mount.localOrigin), { ...options, headers: requestHeaders });
  const headers = mountedResponseHeaders(mount, response);
  if (headers["content-encoding"] && method !== "HEAD") {
    delete headers["content-encoding"];
    delete headers["content-length"];
  }
  if (method === "GET" && response.ok && isRelayAppShell(path, response)) {
    const source: Buffer[] = [];
    await streamResponseBodyChunks(response, (chunk) => { source.push(chunk); }, 256 * 1024, signal);
    response = new Response(mountedAppShell(mount, Buffer.concat(source).toString("utf8")), { status: response.status });
    delete headers["content-length"];
    delete headers["content-encoding"];
  }
  return { response, headers };
}

export function localHttpRequestOptions(method: string, headers: TunnelHeaders, body?: BodyInit, signal?: AbortSignal): RequestInit {
  return {
    method,
    headers: localRequestHeaders(headers),
    body: method === "GET" || method === "HEAD" ? undefined : body,
    redirect: "manual",
    ...(signal ? { signal } : {})
  };
}

export function localWebSocketProtocols(headers: TunnelHeaders): string[] {
  const value = Object.entries(headers).find(([key]) => key.toLowerCase() === "sec-websocket-protocol")?.[1];
  if (!value) return [];
  return [...new Set(value.split(",").map((protocol) => protocol.trim()).filter((protocol) => /^[!#$%&'*+\-.0-9A-Z^_`a-z|~]+$/.test(protocol)))].slice(0, 16);
}

export function localWebSocketClientOptions(headers: TunnelHeaders): ClientOptions {
  return { headers, maxPayload: relayWebSocketMessageMaxBytes };
}

export function localWebSocketMessageBuffer(data: WebSocket.RawData, maxBytes = relayWebSocketMessageMaxBytes): Buffer {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new Error("WebSocket message byte limit must be a non-negative safe integer");
  const body = rawDataToBuffer(data);
  if (body.byteLength > maxBytes) throw new Error(`Desktop backend WebSocket message exceeds ${maxBytes} bytes`);
  return body;
}

function rawDataToBuffer(data: WebSocket.RawData): Buffer {
  if (typeof data === "string") return Buffer.from(data, "utf8");
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function boundedWebSocketCloseReason(reason: string, maxBytes = 123): string {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new Error("WebSocket close reason byte limit must be a non-negative safe integer");
  const encoder = new TextEncoder();
  let bounded = "";
  for (const character of reason) {
    const candidate = `${bounded}${character}`;
    if (encoder.encode(candidate).byteLength > maxBytes) break;
    bounded = candidate;
  }
  return bounded;
}

export async function readResponseBodyChunks(response: Response, maxBytes = relayHttpResponseMaxBytes): Promise<Buffer[]> {
  const chunks: Buffer[] = [];
  await streamResponseBodyChunks(response, (chunk) => {
    chunks.push(chunk);
  }, maxBytes);
  return chunks;
}

export async function streamResponseBodyChunks(
  response: Response,
  onChunk: (chunk: Buffer) => void | Promise<void>,
  maxBytes = relayHttpResponseMaxBytes,
  signal?: AbortSignal
): Promise<void> {
  if (!Number.isFinite(maxBytes) || maxBytes < 0) throw new Error("Relay response byte limit must be a non-negative finite number");
  const declaredLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    const error = new Error(`Relay response exceeds ${maxBytes} bytes`);
    await response.body?.cancel(error).catch(() => undefined);
    throw error;
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  let totalBytes = 0;
  const onAbort = () => {
    void reader.cancel(signal?.reason).catch(() => undefined);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Relay response forwarding was aborted");
      const { done, value } = await reader.read();
      if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Relay response forwarding was aborted");
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) throw new Error(`Relay response exceeds ${maxBytes} bytes`);
      await onChunk(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}

export function chunkBufferForTunnel(body: Buffer, frameBytes = relayHttpResponseFrameBytes): Buffer[] {
  if (!Number.isSafeInteger(frameBytes) || frameBytes <= 0) throw new Error("Tunnel frame size must be a positive safe integer");
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < body.length; offset += frameBytes) chunks.push(body.subarray(offset, offset + frameBytes));
  return chunks;
}
