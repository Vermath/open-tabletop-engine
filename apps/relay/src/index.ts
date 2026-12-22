import { shareUnavailable } from "./share-unavailable.js";
import { InvalidWebSocketMessageError, isTableDocumentPath, normalizeWebSocketCloseCode, parseTunnelFrameText, serializeTunnelFrame, validateTunnelPath, type TunnelFrame, type TunnelHeaders } from "@open-tabletop/tunnel-protocol";
import { createRelayTable, hostTokenHash, MemoryRateLimiter, relayClientId, relayLimits, relayTableStatus, requestIp, tablePublicUrl, tableSlugFromHost, verifyHostTokenHash, type RelayTableRecord } from "./relay-core.js";

export interface RelayEnv {
  TABLE_TUNNEL: DurableObjectNamespace;
  PUBLIC_BASE_URL?: string;
  /** Optional isolated origin per table, such as https://{table}.play.example. Needs wildcard DNS and TLS. */
  PUBLIC_TABLE_ORIGIN?: string;
}

interface StoredTable {
  slug: string;
  hostTokenHash: string;
  publicUrl: string;
  expiresAt: string;
  /** Set when a host first proves it owns the address. */
  claimed?: boolean;
}

interface PendingHttpResponse {
  response?: Extract<TunnelFrame, { type: "http.response" }>;
  chunks: Uint8Array[];
  bytes: number;
  method: string;
  resolve(response: Response): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

class RelayHttpResponseError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const limiter = (maxRequests: number) => new MemoryRateLimiter({ windowMs: relayLimits.rateLimitWindowMs, maxRequests });
const rateLimiter = limiter(relayLimits.maxRequestsPerWindow);
const syncReadLimiter = limiter(relayLimits.maxSyncReadsPerWindow);
const clientFileLimiter = limiter(relayLimits.maxClientFilesPerWindow);

// The client loads many chunks at once. Count only direct, hashed build files
// separately so a page reload cannot consume the budget for the next move.
const clientFile = /^\/assets\/[A-Za-z0-9_.-]{1,128}-[A-Za-z0-9_-]{8,32}\.(?:js|mjs|css|woff2)$/;
const campaignSync = /^\/api\/v1\/campaigns\/[A-Za-z0-9_-]{1,128}\/(?:snapshot|call|character-claims|character-transfers|worlds)$/;

interface TableAddress {
  slug: string;
  path: string;
  isolated: boolean;
}

function tableAddress(url: URL, env: RelayEnv): TableAddress | undefined {
  const isolated = tableSlugFromHost(url.host, env.PUBLIC_TABLE_ORIGIN);
  if (isolated) return { slug: isolated, path: url.pathname, isolated: true };
  const match = /^\/t\/([^/]+)(\/.*)?$/.exec(url.pathname);
  return match ? { slug: match[1]!, path: match[2] ?? "/", isolated: false } : undefined;
}

function requestLimiter(request: Request, table: TableAddress | undefined) {
  if (!table || !/^tbl_[A-Za-z0-9_-]{20,128}$/.test(table.slug) || request.headers.has("upgrade")
    || (request.method !== "GET" && request.method !== "HEAD")) return rateLimiter;
  if (clientFile.test(table.path)) return clientFileLimiter;
  return campaignSync.test(table.path) ? syncReadLimiter : rateLimiter;
}

export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    const url = new URL(request.url);
    const table = tableAddress(url, env);
    const rateLimit = requestLimiter(request, table).check(requestIp(request));
    if (!rateLimit.allowed) {
      const seconds = Math.ceil(rateLimit.retryAfterMs / 1000);
      if (table && wantsTableDocument(request, table.path)) return shareUnavailable("rate_limited", 429, seconds);
      return json({ error: "rate_limited", message: `The relay is busy. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.` },
        429, { "retry-after": String(seconds) });
    }
    // An isolated origin serves its own table and nothing else.
    if (table?.isolated) return proxyTable(request, env, table.slug, `${table.path}${url.search}`);
    if (request.method === "POST" && url.pathname === "/v1/tables") return createTable(request, env);

    const ownedMatch = /^\/v1\/tables\/([^/]+)$/.exec(url.pathname);
    if (request.method === "DELETE" && ownedMatch) {
      const stub = maybeTableStub(env, ownedMatch[1]!);
      return stub ? stub.fetch(doRequest(request, "/release")) : json({ error: "bad_table_slug" }, 400);
    }

    const hostMatch = /^\/v1\/hosts\/([^/]+)$/.exec(url.pathname);
    if (hostMatch) {
      const stub = maybeTableStub(env, hostMatch[1]!);
      return stub ? stub.fetch(doRequest(request, "/host")) : json({ error: "bad_table_slug" }, 400);
    }

    const statusMatch = /^\/v1\/tables\/([^/]+)\/status$/.exec(url.pathname);
    if (request.method === "GET" && statusMatch) {
      const stub = maybeTableStub(env, statusMatch[1]!);
      return stub ? stub.fetch(new Request("https://table.internal/status")) : json({ error: "bad_table_slug" }, 400);
    }

    if (table) {
      const { slug, path } = table;
      if (env.PUBLIC_TABLE_ORIGIN && maybeTableStub(env, slug)) {
        // Never run a table's scripts on the shared origin once isolation is on.
        // Old links keep working because the page moves to the table's own origin.
        if (!wantsTableDocument(request, path + url.search)) return json({ error: "table_moved" }, 421);
        return new Response(null, { status: 307, headers: {
          location: tablePublicUrl(slug, url.origin, env.PUBLIC_TABLE_ORIGIN) + path + url.search,
          "cache-control": "no-store", "referrer-policy": "no-referrer"
        } });
      }
      return proxyTable(request, env, slug, `${path}${url.search}`);
    }

    return json({ error: "not_found" }, 404);
  }
};

function proxyTable(request: Request, env: RelayEnv, slug: string, localPath: string): Response | Promise<Response> {
  const stub = maybeTableStub(env, slug);
  if (!stub) return wantsTableDocument(request, localPath) ? shareUnavailable("unknown_table", 400) : json({ error: "bad_table_slug" }, 400);
  const endpoint = request.headers.get("upgrade")?.toLowerCase() === "websocket" ? "/ws" : "/http";
  return stub.fetch(doRequest(request, `${endpoint}?path=${encodeURIComponent(localPath)}`));
}

export class TableTunnel {
  private hostSocket: WebSocket | undefined;
  private hostHeardAt = 0;
  private hostTimer: ReturnType<typeof setInterval> | undefined;
  private readonly pendingHttp = new Map<string, PendingHttpResponse>();
  private bufferedHttpRequestBytes = 0;
  private bufferedHttpResponseBytes = 0;
  private activeHttpRequests = 0;
  private readonly playerSockets = new Map<string, WebSocket>();

  constructor(private readonly state: DurableObjectState, private readonly env: RelayEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/internal/create") return this.create(request);
    if (request.method === "GET" && url.pathname === "/status") return this.status();
    if (url.pathname === "/host") return this.acceptHost(request);
    if (request.method === "DELETE" && url.pathname === "/release") return this.release(request);
    if (url.pathname === "/http") return this.proxyHttp(request, url.searchParams.get("path") ?? "/");
    if (url.pathname === "/ws") return this.proxyWebSocket(request, url.searchParams.get("path") ?? "/");
    return json({ error: "not_found" }, 404);
  }

  private async create(request: Request): Promise<Response> {
    const table = (await request.json()) as StoredTable;
    await this.state.storage.put("table", table);
    await this.state.storage.setAlarm(Date.parse(table.expiresAt));
    return json({ ok: true }, 201);
  }

  /** Remove abandoned addresses. A table with its host still connected is renewed instead. */
  async alarm(): Promise<void> {
    const table = await this.table();
    if (!table) return;
    if (this.hostConnected()) return this.renewTable(table, true);
    const expiresAt = Date.parse(table.expiresAt);
    if (expiresAt > Date.now()) return this.state.storage.setAlarm(expiresAt);
    await this.state.storage.deleteAll();
  }

  /** Lets the host retire an address so an old link can never reach the table again. */
  private async release(request: Request): Promise<Response> {
    const table = await this.table();
    if (!table) return json({ error: "unknown_table" }, 404);
    const token = hostTokenFromRequest(request);
    if (!token || !(await verifyHostTokenHash(token, table.hostTokenHash))) return json({ error: "bad_host_token" }, 401);
    if (this.hostSocket) this.closeHost(this.hostSocket, 1000, "Table address retired");
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
    return json({ ok: true });
  }

  private async status(): Promise<Response> {
    const table = await this.table();
    if (!table) return json({ error: "unknown_table" }, 404);
    const status = relayTableStatus({ slug: table.slug, expiresAt: table.expiresAt, hostConnected: this.hostConnected() });
    return json({ ...status, expired: status.expired && !status.hostConnected });
  }

  private async acceptHost(request: Request): Promise<Response> {
    const table = await this.table();
    if (!table) return json({ error: "unknown_table" }, 404);
    if (isExpired(table)) return json({ error: "table_expired" }, 410);
    const token = hostTokenFromRequest(request);
    if (!token || !(await verifyHostTokenHash(token, table.hostTokenHash))) return json({ error: "bad_host_token" }, 401);
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_required" }, 426);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    server.accept();
    this.replaceHostSocket(server);
    this.watchHost(server);
    // An address can move when the operator turns on isolated origins.
    if (this.env.PUBLIC_TABLE_ORIGIN) table.publicUrl = tablePublicUrl(table.slug, this.env.PUBLIC_BASE_URL ?? "", this.env.PUBLIC_TABLE_ORIGIN);
    table.claimed = true;
    await this.renewTable(table, true);
    server.addEventListener("message", (event) => {
      if (this.hostSocket !== server) return;
      this.hostHeardAt = Date.now();
      this.handleHostMessage(String(event.data)).catch((error) => this.closeHost(server, 1011, error.message));
    });
    server.addEventListener("close", () => this.closeHost(server, 1000, "Host disconnected"));
    server.addEventListener("error", () => this.closeHost(server, 1011, "Host socket error"));
    return new Response(null, { status: 101, webSocket: client, headers: {
      // The host trusts x-otte-relay-client only from a relay that overwrites it.
      "x-otte-relay-client-id": "1", "x-otte-public-url": table.publicUrl
    } });
  }

  /** Quiet connections stay open, and a host that vanished without closing is noticed. */
  private watchHost(socket: WebSocket): void {
    clearInterval(this.hostTimer);
    this.hostHeardAt = Date.now();
    this.hostTimer = setInterval(() => {
      if (this.hostSocket !== socket) return;
      if (Date.now() - this.hostHeardAt >= relayLimits.hostSilenceMs) return this.closeHost(socket, 1011, "Host stopped responding");
      this.trySendHost({ type: "control.ping", sentAt: new Date().toISOString() });
    }, relayLimits.hostPingIntervalMs);
  }

  private async proxyHttp(request: Request, path: string): Promise<Response> {
    const table = await this.table();
    if (!table) return missingShare(request, path, "unknown_table", 404);
    if (isExpired(table) && !this.hostConnected()) return missingShare(request, path, "table_expired", 410);
    if (!this.hostConnected()) return missingShare(request, path, "host_offline", 503);
    let tunnelPath: string;
    try {
      tunnelPath = safeRelayPath(path);
    } catch {
      return json({ error: "bad_tunnel_path" }, 400);
    }
    if (this.activeHttpRequests >= relayLimits.maxPendingHttpRequestsPerTable || this.pendingHttp.size >= relayLimits.maxPendingHttpRequestsPerTable) {
      return json({ error: "too_many_http_requests" }, 429);
    }
    this.activeHttpRequests += 1;
    let reservedRequestBytes = 0;
    try {
      const declaredLength = Number(request.headers.get("content-length") ?? "0");
      if (declaredLength > relayLimits.maxRequestBodyBytes) return json({ error: "request_too_large" }, 413);
      const body = request.method === "GET" || request.method === "HEAD"
        ? { chunks: [] as Uint8Array[], tooLarge: false, capacityExceeded: false }
        : await readBoundedRequestBody(request, relayLimits.maxRequestBodyBytes, (bytes) => {
            if (this.bufferedHttpRequestBytes + bytes > relayLimits.maxBufferedHttpRequestBytesPerTable) return false;
            this.bufferedHttpRequestBytes += bytes;
            reservedRequestBytes += bytes;
            return true;
          });
      if (body.tooLarge) return json({ error: "request_too_large" }, 413);
      if (body.capacityExceeded) return json({ error: "request_buffer_full" }, 429);
      const headers = await tunnelRequestHeaders(request, table);
      const requestId = crypto.randomUUID();
      const responsePromise = this.waitForHttpResponse(requestId, request.method);
      try {
        this.sendHost({ type: "http.request", requestId, method: request.method, path: tunnelPath, headers });
        for (const chunk of body.chunks) this.sendHost({ type: "http.body", requestId, bodyBase64: bytesToBase64(chunk) });
        this.sendHost({ type: "http.end", requestId });
      } catch {
        this.discardPendingHttpResponse(requestId, new RelayHttpResponseError(503, "host_offline", "Desktop host is not connected"));
        void responsePromise.catch(() => undefined);
        return missingShare(request, path, "host_offline", 503);
      }
      try {
        return await responsePromise;
      } catch (error) {
        if (error instanceof RelayHttpResponseError) return json({ error: error.code }, error.status);
        throw error;
      }
    } finally {
      this.bufferedHttpRequestBytes = Math.max(0, this.bufferedHttpRequestBytes - reservedRequestBytes);
      this.activeHttpRequests = Math.max(0, this.activeHttpRequests - 1);
    }
  }

  private async proxyWebSocket(request: Request, path: string): Promise<Response> {
    const table = await this.table();
    if (!table) return json({ error: "unknown_table" }, 404);
    if (isExpired(table) && !this.hostConnected()) return json({ error: "table_expired" }, 410);
    if (!this.hostConnected()) return json({ error: "host_offline" }, 503);
    let tunnelPath: string;
    try {
      tunnelPath = safeRelayPath(path);
    } catch {
      return json({ error: "bad_tunnel_path" }, 400);
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_required" }, 426);
    const selectedProtocol = selectRelayWebSocketProtocol(request.headers.get("sec-websocket-protocol"));
    const headers = await tunnelRequestHeaders(request, table);
    // Nothing may wait between these checks and the new socket, or players who join together pass the limit.
    if (!this.hostConnected()) return json({ error: "host_offline" }, 503);
    if (this.playerSockets.size >= relayLimits.maxClientWebSocketsPerTable) return json({ error: "too_many_websockets" }, 429);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    const socketId = crypto.randomUUID();
    server.binaryType = "arraybuffer";
    server.accept();
    try {
      this.sendHost({ type: "ws.open", socketId, path: tunnelPath, headers });
    } catch {
      server.close(1011, "Desktop host is not connected");
      return json({ error: "host_offline" }, 503);
    }
    this.playerSockets.set(socketId, server);
    const allowance = { startedAt: Date.now(), messages: 0 };
    server.addEventListener("message", (event) => {
      const now = Date.now();
      if (now - allowance.startedAt >= relayLimits.clientMessageWindowMs) Object.assign(allowance, { startedAt: now, messages: 0 });
      if (++allowance.messages > relayLimits.maxClientMessagesPerWindow) return this.closePlayer(socketId, 1008, "Too many messages");
      this.handlePlayerWebSocketMessage(socketId, server, event.data as string | ArrayBuffer);
    });
    server.addEventListener("close", (event) => {
      if (!this.playerSockets.delete(socketId)) return;
      this.trySendHost({ type: "ws.close", socketId, code: normalizeWebSocketCloseCode(event.code), reason: event.reason });
    });
    server.addEventListener("error", () => this.closePlayer(socketId, 1011, "Relay client socket error"));
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: selectedProtocol ? { "sec-websocket-protocol": selectedProtocol } : undefined
    });
  }

  private async handleHostMessage(text: string): Promise<void> {
    let frame: TunnelFrame;
    try {
      frame = parseTunnelFrameText(text);
    } catch (error) {
      if (error instanceof InvalidWebSocketMessageError) {
        return this.closePlayer(error.socketId, 1002, "Invalid WebSocket message frame");
      }
      throw error;
    }
    if (frame.type === "host.hello" || frame.type === "control.ping") {
      const table = await this.table();
      if (table) await this.renewTable(table);
      return;
    }
    if (frame.type === "http.response") {
      const pending = this.pendingHttp.get(frame.requestId);
      if (pending) pending.response = frame;
      return;
    }
    if (frame.type === "http.error") {
      const pending = this.takePendingHttpResponse(frame.requestId);
      pending?.resolve(json({ error: frame.code, message: frame.message }, frame.status));
      return;
    }
    if (frame.type === "http.body") {
      const pending = this.pendingHttp.get(frame.requestId);
      if (!pending) return;
      const chunk = base64ToBytes(frame.bodyBase64);
      if (
        pending.bytes + chunk.byteLength > relayLimits.maxHttpResponseBodyBytes ||
        this.bufferedHttpResponseBytes + chunk.byteLength > relayLimits.maxBufferedHttpResponseBytesPerTable
      ) {
        const rejected = this.takePendingHttpResponse(frame.requestId);
        rejected?.resolve(json({ error: "host_response_too_large" }, 502));
        return;
      }
      pending.chunks.push(chunk);
      pending.bytes += chunk.byteLength;
      this.bufferedHttpResponseBytes += chunk.byteLength;
      return;
    }
    if (frame.type === "http.end") {
      const pending = this.takePendingHttpResponse(frame.requestId, false);
      if (!pending) return;
      if (!pending.response) {
        this.releaseBufferedHttpResponseBytes(pending.bytes);
        pending.resolve(json({ error: "invalid_host_response" }, 502));
        return;
      }
      const responseBody = pending.method === "HEAD" || responseStatusForbidsBody(pending.response.status)
        ? null
        : this.bufferedHttpResponseStream(pending.chunks, pending.bytes);
      if (responseBody === null) this.releaseBufferedHttpResponseBytes(pending.bytes);
      try {
        pending.resolve(new Response(responseBody, { status: pending.response.status, headers: pending.response.headers }));
      } catch {
        if (responseBody) void responseBody.cancel().catch(() => undefined);
        pending.resolve(json({ error: "invalid_host_response" }, 502));
      }
      return;
    }
    if (frame.type === "ws.message") {
      const socket = this.playerSockets.get(frame.socketId);
      if (!socket) return;
      const body = base64ToBytes(frame.bodyBase64);
      if (body.byteLength > relayLimits.maxClientWebSocketMessageBytes) {
        return this.closePlayer(frame.socketId, 1009, "Desktop host message is too large");
      }
      // A text WebSocket frame must reach the browser as a string, including
      // when the payload is empty. Older senders omit the flag for binary.
      let payload: string | Uint8Array = body;
      if (frame.text) {
        try {
          payload = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
        } catch {
          return this.closePlayer(frame.socketId, 1007, "Invalid WebSocket text");
        }
      }
      try {
        socket.send(payload);
      } catch {
        this.closePlayer(frame.socketId, 1011, "Relay client send failed");
      }
      return;
    }
    if (frame.type === "ws.close") {
      this.closePlayer(frame.socketId, normalizeWebSocketCloseCode(frame.code, 1000), frame.reason ?? "", false);
    }
  }

  private waitForHttpResponse(requestId: string, method: string): Promise<Response> {
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.takePendingHttpResponse(requestId);
        pending?.reject(new RelayHttpResponseError(504, "host_response_timeout", "Relay timed out waiting for desktop host response"));
      }, relayLimits.maxHttpWaitMs);
      this.pendingHttp.set(requestId, { chunks: [], bytes: 0, method, resolve, reject, timer });
    });
  }

  private discardPendingHttpResponse(requestId: string, error: Error): void {
    this.takePendingHttpResponse(requestId)?.reject(error);
  }

  private takePendingHttpResponse(requestId: string, releaseBuffered = true): PendingHttpResponse | undefined {
    const pending = this.pendingHttp.get(requestId);
    if (!pending) return undefined;
    clearTimeout(pending.timer);
    this.pendingHttp.delete(requestId);
    if (releaseBuffered) this.releaseBufferedHttpResponseBytes(pending.bytes);
    return pending;
  }

  private bufferedHttpResponseStream(chunks: Uint8Array[], totalBytes: number): ReadableStream<Uint8Array> {
    let index = 0;
    let remainingBytes = totalBytes;
    const release = (bytes: number) => {
      const released = Math.min(bytes, remainingBytes);
      remainingBytes -= released;
      this.releaseBufferedHttpResponseBytes(released);
    };
    return new ReadableStream<Uint8Array>({
      pull: (controller) => {
        const chunk = chunks[index];
        if (!chunk) {
          release(remainingBytes);
          chunks.length = 0;
          controller.close();
          return;
        }
        chunks[index] = new Uint8Array(0);
        index += 1;
        release(chunk.byteLength);
        controller.enqueue(chunk);
        if (index >= chunks.length) {
          chunks.length = 0;
          controller.close();
        }
      },
      cancel: () => {
        chunks.length = 0;
        release(remainingBytes);
      }
    }, { highWaterMark: 0 });
  }

  private releaseBufferedHttpResponseBytes(bytes: number): void {
    this.bufferedHttpResponseBytes = Math.max(0, this.bufferedHttpResponseBytes - bytes);
  }

  private hostConnected(): boolean {
    return this.hostSocket?.readyState === 1;
  }

  private replaceHostSocket(socket: WebSocket): void {
    const previous = this.hostSocket;
    if (previous) {
      this.closeHost(previous, 1012, "Host replaced by a newer tunnel connection");
    }
    this.hostSocket = socket;
  }

  private sendHost(frame: TunnelFrame): void {
    const socket = this.hostSocket;
    if (!socket || socket.readyState !== 1) throw new Error("Desktop host is not connected");
    try {
      socket.send(serializeTunnelFrame(frame));
    } catch (error) {
      this.closeHost(socket, 1011, "Host socket send failed");
      throw error;
    }
  }

  private trySendHost(frame: TunnelFrame): void {
    if (!this.hostConnected()) return;
    try {
      this.sendHost(frame);
    } catch {
      // sendHost closes the failed host connection and all dependent player sockets.
    }
  }

  private closePlayer(socketId: string, code: number, reason: string, notifyHost = true): void {
    const socket = this.playerSockets.get(socketId);
    if (!socket) return;
    this.playerSockets.delete(socketId);
    try {
      socket.close(code, reason);
    } catch {
      // A departing player must not interrupt the host or other sockets.
    }
    if (notifyHost) this.trySendHost({ type: "ws.close", socketId, code, reason });
  }

  private handlePlayerWebSocketMessage(socketId: string, socket: WebSocket, data: string | ArrayBuffer): void {
    if (this.playerSockets.get(socketId) !== socket) return;
    const body = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
    if (body.byteLength > relayLimits.maxClientWebSocketMessageBytes) {
      return this.closePlayer(socketId, 1009, "Relay client message is too large");
    }
    this.trySendHost({ type: "ws.message", socketId, bodyBase64: bytesToBase64(body), ...(typeof data === "string" && { text: true }) });
  }

  private async table(): Promise<StoredTable | undefined> {
    return this.state.storage.get<StoredTable>("table");
  }

  private async renewTable(table: StoredTable, force = false): Promise<void> {
    const lifetime = table.claimed ? relayLimits.claimedTableTtlMs : relayLimits.tableTtlMs;
    const expiresAt = Date.now() + lifetime;
    if (!force && expiresAt - Date.parse(table.expiresAt) < relayLimits.renewIntervalMs) return;
    table.expiresAt = new Date(expiresAt).toISOString();
    await this.state.storage.put("table", table);
    await this.state.storage.setAlarm(expiresAt);
  }

  private closeHost(socket: WebSocket, code: number, reason: string): void {
    if (this.hostSocket !== socket) return;
    this.hostSocket = undefined;
    clearInterval(this.hostTimer);
    for (const pending of this.pendingHttp.values()) {
      clearTimeout(pending.timer);
      this.releaseBufferedHttpResponseBytes(pending.bytes);
      pending.reject(new RelayHttpResponseError(502, "host_disconnected", reason));
    }
    this.pendingHttp.clear();
    const safeCode = normalizeWebSocketCloseCode(code);
    const closeReason = boundedWebSocketCloseReason(reason);
    if (socket.readyState < 2) {
      try {
        socket.close(safeCode, closeReason);
      } catch {
        // The socket may have transitioned to closed between the state check and close.
      }
    }
    for (const socket of this.playerSockets.values()) {
      try {
        socket.close(safeCode, closeReason);
      } catch {
        // Continue closing the remaining dependent sockets.
      }
    }
    this.playerSockets.clear();
  }
}

function boundedWebSocketCloseReason(reason: string): string {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const character of reason) {
    const characterBytes = encoder.encode(character).byteLength;
    if (bytes + characterBytes > 123) break;
    result += character;
    bytes += characterBytes;
  }
  return result;
}

async function createTable(request: Request, env: RelayEnv): Promise<Response> {
  const publicBaseUrl = env.PUBLIC_BASE_URL ?? new URL(request.url).origin;
  const table: RelayTableRecord = createRelayTable({ publicBaseUrl, originTemplate: env.PUBLIC_TABLE_ORIGIN });
  await tableStub(env, table.slug).fetch(
    new Request("https://table.internal/internal/create", {
      method: "POST",
      body: JSON.stringify({
        slug: table.slug,
        publicUrl: table.publicUrl,
        expiresAt: table.expiresAt,
        hostTokenHash: await hostTokenHash(table.hostToken)
      } satisfies StoredTable)
    })
  );
  return json(table, 201);
}

function tableStub(env: RelayEnv, slug: string): DurableObjectStub {
  if (!/^tbl_[a-zA-Z0-9_-]{20,}$/.test(slug)) throw new Error("Invalid table slug");
  return env.TABLE_TUNNEL.get(env.TABLE_TUNNEL.idFromName(slug));
}

function maybeTableStub(env: RelayEnv, slug: string): DurableObjectStub | undefined {
  return /^tbl_[a-zA-Z0-9_-]{20,}$/.test(slug) ? tableStub(env, slug) : undefined;
}

function doRequest(source: Request, path: string): Request {
  return new Request(`https://table.internal${path}`, source);
}

function hostTokenFromRequest(request: Request): string | undefined {
  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice("bearer ".length).trim();
  return undefined;
}

/** Overwrite any value a player supplies, so a host can rely on the relay's own. */
async function tunnelRequestHeaders(request: Request, table: StoredTable): Promise<TunnelHeaders> {
  return { ...requestHeaders(request.headers), "x-otte-relay-client": await relayClientId(requestIp(request), table.hostTokenHash) };
}

function requestHeaders(headers: Headers): TunnelHeaders {
  const result: TunnelHeaders = {};
  for (const [key, value] of headers.entries()) {
    const lower = key.toLowerCase();
    if (
      ["cf-connecting-ip", "cf-ipcountry", "cf-ray", "connection", "content-length", "host", "upgrade"].includes(lower) ||
      (lower.startsWith("sec-websocket-") && lower !== "sec-websocket-protocol")
    )
      continue;
    result[lower] = value;
  }
  return result;
}

export function selectRelayWebSocketProtocol(value: string | null): string | undefined {
  if (!value) return undefined;
  const protocols = value
    .split(",")
    .map((protocol) => protocol.trim())
    .filter((protocol) => /^[!#$%&'*+\-.0-9A-Z^_`a-z|~]+$/.test(protocol));
  return protocols.find((protocol) => protocol === "otte.v1") ?? protocols.find((protocol) => !protocol.startsWith("otte.auth."));
}

export function safeRelayPath(path: string): string {
  return validateTunnelPath(path);
}

function wantsTableDocument(request: Request, path: string) {
  return request.method === "GET" && !request.headers.has("upgrade") && isTableDocumentPath(path)
    && /(?:^|,)\s*text\/html\s*(?:[,;]|$)/i.test(request.headers.get("accept") ?? "");
}

function missingShare(request: Request, path: string, error: "unknown_table" | "table_expired" | "host_offline", status: number) {
  return wantsTableDocument(request, path) ? shareUnavailable(error, status) : json({ error }, status);
}

function isExpired(table: StoredTable): boolean {
  return Date.parse(table.expiresAt) <= Date.now();
}

function responseStatusForbidsBody(status: number): boolean {
  return status === 204 || status === 205 || status === 304;
}

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function readBoundedRequestBody(
  request: Request,
  maxBytes: number,
  reserve: (bytes: number) => boolean
): Promise<{ chunks: Uint8Array[]; tooLarge: boolean; capacityExceeded: boolean }> {
  const reader = request.body?.getReader();
  if (!reader) return { chunks: [], tooLarge: false, capacityExceeded: false };
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return { chunks, tooLarge: false, capacityExceeded: false };
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Relay request body limit exceeded");
        return { chunks: [], tooLarge: true, capacityExceeded: false };
      }
      if (!reserve(value.byteLength)) {
        await reader.cancel("Relay aggregate request body limit exceeded");
        return { chunks: [], tooLarge: false, capacityExceeded: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}
