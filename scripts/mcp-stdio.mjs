#!/usr/bin/env node
// Stdio transport for MCP clients that launch a command. The existing HTTP
// service owns all state, authorization, validation, retries and auditing.
import { createInterface } from "node:readline";

const endpoint = URL.parse(process.env.OTTE_MCP_URL ?? "");
const token = process.env.OTTE_MCP_TOKEN?.trim();
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint?.hostname);
if (!endpoint || (endpoint.protocol !== "https:" && !(loopback && endpoint.protocol === "http:")) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !endpoint.pathname.endsWith("/api/v1/mcp") ||
    !/^otm_[A-Za-z0-9_-]{43}$/.test(token ?? "")) {
  console.error("Set OTTE_MCP_URL to the engine's HTTPS or loopback MCP endpoint and OTTE_MCP_TOKEN to an agent token.");
  process.exit(1);
}

const pending = new Map();
let version;
const send = message => process.stdout.write(JSON.stringify(message) + "\n");
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function forward(message, signal) {
  const { id, method } = message;
  try {
    const response = await fetch(endpoint, {
      method: "POST", redirect: "error", signal,
      headers: {
        "content-type": "application/json", accept: "application/json, text/event-stream",
        authorization: "Bearer " + token,
        ...(version && method !== "initialize" ? { "mcp-protocol-version": version } : {}),
      },
      body: JSON.stringify(message),
    });
    if (id === undefined || signal.aborted) {
      await response.body?.cancel();
      return;
    }
    if (!response.ok) {
      await response.body?.cancel();
      const detail = response.status === 401 ? " Check the token or sign in again." : "";
      return fail(id, -32000, "Engine returned HTTP " + response.status + "." + detail);
    }
    const reply = await response.json();
    if (reply?.jsonrpc !== "2.0" || reply.id !== id || !("result" in reply || "error" in reply)) {
      return fail(id, -32603, "Invalid response from the engine.");
    }
    if (method === "initialize" && typeof reply.result?.protocolVersion === "string") version = reply.result.protocolVersion;
    if (!signal.aborted) send(reply);
  } catch {
    if (id !== undefined && !signal.aborted) fail(id, -32000, "Could not reach the engine. Check the result of a write before retrying.");
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
for await (const line of input) {
  if (!line.trim()) continue;
  let message;
  try { message = JSON.parse(line); }
  catch { fail(null, -32700, "Parse error."); continue; }
  if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") {
    fail(null, -32600, "Invalid request.");
    continue;
  }
  const { id, method } = message;
  if (id === undefined && method === "notifications/cancelled") {
    pending.get(message.params?.requestId)?.controller.abort();
    continue;
  }
  const controller = new AbortController();
  if (id === undefined && method.startsWith("notifications/")) {
    await forward(message, controller.signal);
    continue;
  }
  if ((typeof id !== "string" && !Number.isSafeInteger(id)) || pending.has(id)) {
    fail(null, -32600, "Expected a unique request ID.");
    continue;
  }
  if (pending.size >= 32) {
    fail(id, -32000, "Too many concurrent requests.");
    continue;
  }
  const done = forward(message, controller.signal).finally(() => pending.delete(id));
  pending.set(id, { controller, done });
}
await Promise.all([...pending.values()].map(item => item.done));
