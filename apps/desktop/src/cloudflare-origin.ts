import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { validateTunnelPath, type TunnelHeaders } from "@open-tabletop/tunnel-protocol";
import { proxyApiUpgrade } from "@open-tabletop/web/static-runtime";
import { mountedRequestHeaders, type RelayMount } from "./relay-mount.js";
import {
  fetchMountedTable, localRequestHeaders, relayBufferedHttpRequestMaxBytes,
  relayHttpRequestMaxBytes, streamResponseBodyChunks
} from "./tunnel-client.js";

function scopedRequest(mount: RelayMount | undefined, request: IncomingMessage) {
  if (!mount || request.headers.host !== new URL(mount.origin).host) return;
  const scheme = request.headers["x-forwarded-proto"];
  if (scheme && scheme !== "https" && scheme !== "wss") return;
  const raw = request.url ?? "";
  const relative = raw.slice(mount.path.length);
  if (!raw.startsWith(mount.path) || (relative && !relative.startsWith("/") && !relative.startsWith("?"))) return;
  let path: string;
  try {
    path = validateTunnelPath(relative.startsWith("/") ? relative : "/" + relative);
  } catch { return; }
  const incoming: TunnelHeaders = {};
  for (const [key, value] of Object.entries(request.headers)) {
    // A Quick Tunnel has no relay-signed player identity. Keep normal API
    // sign-in limits and never pass a caller's claim or edge IP to the API.
    if (typeof value !== "string" || key.startsWith("cf-") || key.startsWith("x-otte-relay-")
      || key === "x-real-ip" || key === "true-client-ip" || key === "referer") continue;
    incoming[key] = value;
  }
  const headers = mountedRequestHeaders(mount, incoming);
  if (headers) return { path, headers, mount };
}

/** cloudflared gets only this disposable, initially closed gate, never the API or renderer port. */
export async function openCloudflareOrigin() {
  let publication: RelayMount | undefined;
  let buffered = 0;
  const sockets = new Set<Socket>();

  async function forward(request: IncomingMessage, response: ServerResponse) {
    const scoped = scopedRequest(publication, request);
    if (!scoped) return response.writeHead(404).end();
    const { path, headers, mount } = scoped;
    const method = request.method ?? "GET";
    if (!["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(method)) return response.writeHead(405).end();
    const cancellation = new AbortController();
    response.once("close", () => cancellation.abort());
    const signal = AbortSignal.any([cancellation.signal, AbortSignal.timeout(120_000)]);
    let bytes = 0;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        if (chunk.length + bytes > relayHttpRequestMaxBytes || buffered + chunk.length > relayBufferedHttpRequestMaxBytes) {
          request.resume();
          return response.writeHead(bytes + chunk.length > relayHttpRequestMaxBytes ? 413 : 429, { connection: "close" }).end();
        }
        buffered += chunk.length;
        bytes += chunk.length;
        chunks.push(chunk);
      }
      const result = await fetchMountedTable(
        mount, path, method, { ...headers, "accept-encoding": "identity" },
        bytes ? Buffer.concat(chunks) : undefined, signal
      );
      const outgoing = result.headers;
      delete outgoing.connection;
      delete outgoing["keep-alive"];
      delete outgoing["transfer-encoding"];
      if (path.startsWith("/api/") || outgoing["set-cookie"]) outgoing["cache-control"] = "private, no-store";
      response.writeHead(result.response.status, outgoing);
      await streamResponseBodyChunks(result.response, async chunk => {
        if (!response.write(chunk)) await once(response, "drain", { signal });
      }, undefined, signal);
      response.end();
    } finally {
      buffered -= bytes;
    }
  }

  const server = createServer({ requestTimeout: 60_000 }, (request, response) => {
    void forward(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else response.writeHead(502).end();
    });
  });
  server.maxConnections = 128;
  server.on("connection", socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (request, socket, head) => {
    const scoped = scopedRequest(publication, request);
    if (!scoped || !scoped.headers.origin || request.method !== "GET"
      || request.headers.upgrade?.toLowerCase() !== "websocket" || scoped.path.split("?")[0] !== "/api/v1/realtime") {
      socket.destroy();
      return;
    }
    const headers = localRequestHeaders(scoped.headers);
    for (const [name, value] of Object.entries(scoped.headers)) {
      if (name.startsWith("sec-websocket-")) headers[name] = value;
    }
    request.url = scoped.path;
    request.headers = { ...headers, connection: "Upgrade", upgrade: "websocket", host: new URL(scoped.mount.localOrigin).host };
    proxyApiUpgrade(scoped.mount.localOrigin, request, socket, head, sockets);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not open a loopback tunnel");
  return {
    url: "http://127.0.0.1:" + address.port,
    publish(mount: RelayMount) { publication = mount; },
    close() {
      publication = undefined;
      server.close();
      for (const socket of sockets) socket.destroy();
    }
  };
}
