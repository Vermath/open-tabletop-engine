import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import http, {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import https from "node:https";
import type { Socket } from "node:net";
import { extname, join, normalize, relative, sep } from "node:path";
import type { Duplex } from "node:stream";
import { acceptedEncodings, isCompressibleAsset, precompressionMinBytes } from "./static-encoding.js";

export interface WebStaticRuntimeOptions {
  host?: string;
  port?: number;
  root: string;
  apiBaseUrl?: string;
  assetCdnBaseUrl?: string;
  /** OTTE_CALL_EMBED_URL: the voice and video room the operator allows the client to frame. */
  callEmbedUrl?: string;
  /** First-party, opt-in WebRTC. Both API and web host must enable the same mode. */
  tableCalls?: string;
  closeTimeoutMs?: number;
}

export interface WebStaticRuntime {
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
}

export function configuredAssetCdnOrigin(value: string | undefined): string | undefined {
  const configured = value?.trim();
  if (!configured) return undefined;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("OTTE_ASSET_CDN_BASE_URL must be an absolute HTTP(S) URL");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.hostname.includes("*")) {
    throw new Error("OTTE_ASSET_CDN_BASE_URL must be a credential-free, non-wildcard HTTP(S) URL");
  }
  const loopbackHttp = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
  if (url.protocol !== "https:" && !loopbackHttp) {
    throw new Error("OTTE_ASSET_CDN_BASE_URL must use HTTPS outside loopback development");
  }
  return url.origin;
}

/**
 * Origin of the operator's voice and video provider, from OTTE_CALL_EMBED_URL.
 * It is the only third-party origin the client may frame, so it must be one
 * fixed origin: the `{room}` placeholder is allowed after the host only.
 */
export function configuredCallEmbedOrigin(value: string | undefined): string | undefined {
  const configured = value?.trim();
  if (!configured) return undefined;
  if (/[{}]/.test(configured.replaceAll("{room}", ""))) {
    throw new Error("OTTE_CALL_EMBED_URL supports only the {room} placeholder");
  }
  let url: URL;
  let other: URL;
  try {
    url = new URL(configured.replaceAll("{room}", "a"));
    other = new URL(configured.replaceAll("{room}", "b"));
  } catch {
    throw new Error("OTTE_CALL_EMBED_URL must be an absolute HTTPS URL");
  }
  const loopbackHttp = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
  if (url.protocol !== "https:" && !loopbackHttp) {
    throw new Error("OTTE_CALL_EMBED_URL must use HTTPS outside loopback development");
  }
  if (url.username || url.password || url.hostname.includes("*")) {
    throw new Error("OTTE_CALL_EMBED_URL must be a credential-free, non-wildcard URL");
  }
  if (url.origin !== other.origin) {
    throw new Error("OTTE_CALL_EMBED_URL may use {room} in the path, query or fragment, not in the host");
  }
  return url.origin;
}

export function createWebContentSecurityPolicy(assetCdnBaseUrl?: string, callEmbedUrl?: string): string {
  const assetCdnOrigin = configuredAssetCdnOrigin(assetCdnBaseUrl);
  const callEmbedOrigin = configuredCallEmbedOrigin(callEmbedUrl);
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${assetCdnOrigin ? ` ${assetCdnOrigin}` : ""}`,
    "worker-src 'self' blob:",
    // Without a configured call provider there is no frame-src, so frames fall back to default-src 'self'.
    ...(callEmbedOrigin ? [`frame-src 'self' ${callEmbedOrigin}`] : []),
  ].join("; ");
}

export const webContentSecurityPolicy = createWebContentSecurityPolicy();

/**
 * Devices stay disabled until the operator enables native calls or an embedded
 * provider. A trusted frame can only receive what its parent is allowed.
 */
export function createWebPermissionsPolicy(callEmbedUrl?: string, tableCalls?: string): string {
  const callEmbedOrigin = configuredCallEmbedOrigin(callEmbedUrl);
  if (!callEmbedOrigin && tableCalls !== "direct" && tableCalls !== "relay") return "camera=(), geolocation=(), microphone=()";
  const delegated = callEmbedOrigin ? `(self "${callEmbedOrigin}")` : "(self)";
  return `camera=${delegated}, geolocation=(), microphone=${delegated}, display-capture=${delegated}`;
}

export function createWebSecurityHeaders(assetCdnBaseUrl?: string, callEmbedUrl?: string, tableCalls?: string): Record<string, string> {
  return {
  "content-security-policy": createWebContentSecurityPolicy(assetCdnBaseUrl, callEmbedUrl),
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "permissions-policy": createWebPermissionsPolicy(callEmbedUrl, tableCalls),
  };
}

export const webSecurityHeaders = createWebSecurityHeaders();
const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json"],
  [".map", "application/json"],
  [".mp3", "audio/mpeg"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".wasm", "application/wasm"],
  [".webmanifest", "application/manifest+json"],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"],
]);

export async function startWebStaticRuntime(
  options: WebStaticRuntimeOptions,
): Promise<WebStaticRuntime> {
  if (!existsSync(join(options.root, "index.html")))
    throw new Error(`Static web bundle missing index.html: ${options.root}`);
  const host = options.host ?? "0.0.0.0";
  const port = options.port ?? 4173;
  const sockets = new Set<Socket>();
  const securityHeaders = createWebSecurityHeaders(options.assetCdnBaseUrl, options.callEmbedUrl, options.tableCalls);
  const server = createServer((request, response) => {
    void handleStaticRequest(server, options, request, response, sockets, securityHeaders).catch(
      (error) => {
        console.error("Static web request failed", error);
        if (!response.headersSent)
          response.writeHead(500, { ...securityHeaders, "content-type": "application/json" });
        response.end(
          JSON.stringify({
            error: "static_runtime_error",
            message: "Static web request failed",
          }),
        );
      },
    );
  });
  server.on("connection", (socket) => {
    trackStaticRuntimeSocket(sockets, socket);
  });
  server.on("upgrade", (request, socket, head) => {
    if (!options.apiBaseUrl || !request.url?.startsWith("/api/")) {
      socket.destroy();
      return;
    }
    proxyApiUpgrade(options.apiBaseUrl, request, socket, head, sockets);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Web runtime did not bind to a TCP port");
  const boundHost = host === "0.0.0.0" ? "127.0.0.1" : host;
  let closePromise: Promise<void> | undefined;
  return {
    host: boundHost,
    port: address.port,
    url: `http://${boundHost}:${address.port}`,
    close: () =>
      (closePromise ??= closeStaticServer(
        server,
        sockets,
        options.closeTimeoutMs ?? 1_000,
      )),
  };
}

function closeStaticServer(
  server: Server,
  sockets: Set<Socket>,
  timeoutMs: number,
): Promise<void> {
  const boundedTimeoutMs = Number.isFinite(timeoutMs)
    ? Math.max(0, Math.floor(timeoutMs))
    : 1_000;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(forceCloseTimer);
      if (error) reject(error);
      else resolve();
    };
    const forceCloseTimer = setTimeout(() => {
      for (const socket of sockets) socket.destroy();
      finish();
    }, boundedTimeoutMs);
    server.close((error) => finish(error ?? undefined));
    server.closeIdleConnections?.();
  });
}

function trackStaticRuntimeSocket(sockets: Set<Socket>, socket: Socket): void {
  if (sockets.has(socket)) return;
  sockets.add(socket);
  socket.once("close", () => sockets.delete(socket));
}

async function handleStaticRequest(
  _server: Server,
  options: WebStaticRuntimeOptions,
  request: IncomingMessage,
  response: ServerResponse,
  sockets: Set<Socket>,
  securityHeaders: Record<string, string>,
): Promise<void> {
  const discovery = request.url?.split("?")[0];
  if (options.apiBaseUrl && (request.url?.startsWith("/api/") ||
      discovery === "/.well-known/oauth-protected-resource/api/v1/mcp" || discovery === "/.well-known/oauth-authorization-server")) {
    proxyApiRequest(options.apiBaseUrl, request, response, sockets, securityHeaders);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { ...securityHeaders, allow: "GET, HEAD" });
    response.end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const file = await resolveStaticPath(options.root, url.pathname);
  if (!file) {
    response.writeHead(404, { ...securityHeaders, "cache-control": "no-store" });
    response.end();
    return;
  }
  const compressible = file.size >= precompressionMinBytes && isCompressibleAsset(relative(options.root, file.path).split(sep).join("/"));
  const variants = acceptedEncodings(request.headers["accept-encoding"]);
  for (const encoding of variants) {
    if (encoding !== "identity" && !compressible) continue;
    const selected = encoding === "identity" ? file : await staticFile(file.path + (encoding === "br" ? ".br" : ".gz"));
    if (!selected) continue;
    response.writeHead(200, {
      ...securityHeaders,
      "content-type": contentTypes.get(extname(file.path)) ?? "application/octet-stream",
      "cache-control": staticCacheControl(options.root, file.path),
      "content-length": selected.size,
      ...(compressible ? { vary: "Accept-Encoding" } : {}),
      ...(encoding !== "identity" ? { "content-encoding": encoding } : {}),
    });
    if (request.method === "HEAD") {
      response.end();
    } else {
      const stream = createReadStream(selected.path);
      response.once("close", () => stream.destroy());
      stream.once("error", (error) => response.destroy(error)).pipe(response);
    }
    return;
  }
  response.writeHead(406, { ...securityHeaders, vary: "Accept-Encoding", "cache-control": "no-store" });
  response.end();
}

export function staticCacheControl(root: string, filePath: string): string {
  const assetPath = relative(join(root, "assets"), filePath);
  const isDirectAsset =
    assetPath.length > 0 &&
    !assetPath.startsWith("..") &&
    !assetPath.includes(sep);
  const isFingerprinted =
    isDirectAsset && /-[A-Za-z0-9_-]{8,}\.[^.]+$/.test(assetPath);
  return isFingerprinted ? "public, max-age=31536000, immutable" : "no-cache";
}

async function staticFile(path: string) {
  try {
    const candidate = await stat(path);
    if (candidate.isFile()) return { path, size: candidate.size };
  } catch {
    // Missing compressed variants fall back to the next acceptable encoding.
  }
  return undefined;
}

async function resolveStaticPath(
  root: string,
  pathname: string,
) {
  let decoded = "/";
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return pathname.startsWith("/assets/") ? undefined : staticFile(join(root, "index.html"));
  }
  const normalized = normalize(decoded)
    .replace(/^[/\\]+/, "")
    .replace(/^(\.\.[/\\])+/, "");
  if (/\.(?:m?js|css)\.(?:br|gz)$/i.test(normalized)) return;
  const requested = join(root, normalized);
  if (requested.startsWith(root)) {
    const file = await staticFile(requested);
    if (file) return file;
  }
  if (
    normalized.startsWith("assets" + sep) ||
    /^(?:index\.html|offline\.html|table-worker\.js|tabletop\.webmanifest|favicon\.svg|tabletop-(?:192|512)\.png)$/.test(normalized)
  ) return;
  return staticFile(join(root, "index.html"));
}

function proxyApiRequest(
  apiBaseUrl: string,
  request: IncomingMessage,
  response: ServerResponse,
  sockets: Set<Socket>,
  securityHeaders: Record<string, string>,
): void {
  const target = targetUrl(apiBaseUrl, request.url ?? "/");
  const client = target.protocol === "https:" ? https : http;
  const proxy = client.request(
    target,
    { method: request.method, headers: proxyHeaders(request, target) },
    (proxyResponse) => {
      if (response.destroyed) {
        proxyResponse.destroy();
        return;
      }
      proxyResponse.on("error", () => response.destroy());
      response.writeHead(
        proxyResponse.statusCode ?? 502,
        { ...proxyResponse.headers, ...securityHeaders },
      );
      proxyResponse.pipe(response);
    },
  );
  proxy.on("socket", (proxySocket) =>
    trackStaticRuntimeSocket(sockets, proxySocket),
  );
  // pipe() does not cancel its destination when the source disappears.
  // A normal IncomingMessage close also fires after a complete POST.
  const cancel = () => {
    request.unpipe(proxy);
    proxy.destroy();
  };
  request.once("error", cancel);
  request.once("close", () => {
    if (!request.complete) cancel();
  });
  response.once("close", () => {
    if (!response.writableFinished) cancel();
  });
  proxy.on("error", (error) => {
    if (response.destroyed || request.aborted) return;
    if (response.headersSent) {
      response.destroy();
      return;
    }
    console.error("API proxy request failed", error);
    response.writeHead(502, {
      ...securityHeaders,
      "content-type": "application/json; charset=utf-8",
    });
    response.end(
      JSON.stringify({
        error: "bad_gateway",
        message: "API proxy request failed",
      }),
    );
  });
  request.pipe(proxy);
}

export function proxyApiUpgrade(
  apiBaseUrl: string,
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  sockets: Set<Socket>,
): void {
  const target = targetUrl(apiBaseUrl, request.url ?? "/");
  const client = target.protocol === "https:" ? https : http;
  const proxy = client.request(target, {
    method: request.method,
    headers: proxyHeaders(request, target),
  });
  proxy.on("socket", (proxySocket) =>
    trackStaticRuntimeSocket(sockets, proxySocket),
  );
  // Once upgraded, Node's HTTP layer no longer owns socket errors. A phone
  // switching networks can reset either half of this tunnel at any time.
  let upstream: Duplex | undefined;
  const closePair = () => {
    socket.destroy();
    if (upstream) upstream.destroy();
    else proxy.destroy();
  };
  socket.on("error", closePair);
  socket.once("close", closePair);
  proxy.on("upgrade", (proxyResponse, proxySocket, proxyHead) => {
    upstream = proxySocket;
    proxySocket.on("error", closePair);
    proxySocket.once("close", closePair);
    if (socket.destroyed) return closePair();
    socket.write(
      `HTTP/${proxyResponse.httpVersion} ${proxyResponse.statusCode} ${proxyResponse.statusMessage}\r\n`,
    );
    for (const [name, value] of Object.entries(proxyResponse.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) socket.write(`${name}: ${item}\r\n`);
      } else if (value !== undefined) {
        socket.write(`${name}: ${value}\r\n`);
      }
    }
    socket.write("\r\n");
    if (proxyHead.length > 0) socket.write(proxyHead);
    if (head.length > 0) proxySocket.write(head);
    proxySocket.pipe(socket).pipe(proxySocket);
  });
  proxy.on("error", closePair);
  proxy.on("response", (response) => {
    // A refused upgrade is a regular HTTP response. Don't leave the browser
    // waiting indefinitely for a 101 that will never arrive.
    response.resume();
    socket.end(`HTTP/1.1 ${response.statusCode ?? 502} Upgrade refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  proxy.end();
}

function targetUrl(apiBaseUrl: string, requestUrl: string): URL {
  const base = new URL(apiBaseUrl);
  return new URL(requestUrl, `${base.protocol}//${base.host}`);
}

function proxyHeaders(
  request: IncomingMessage,
  target: URL,
): IncomingMessage["headers"] {
  return {
    ...request.headers,
    host: target.host,
    "x-forwarded-host": request.headers.host ?? "",
    "x-forwarded-proto": request.headers["x-forwarded-proto"] ?? ("encrypted" in request.socket ? "https" : "http"),
  };
}
