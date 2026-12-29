import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hashSessionToken } from "./app-values.js";
import { canCampaign } from "./campaign-record-access.js";
import { audioUploadAction, decodeAudioUpload } from "./mcp-audio-upload.js";
import { type McpAction, retryKey, workspaceActions } from "./mcp-catalog.js";
import {
  activeOrganizationIdForUser, currentUserIdWithoutSessionTouch, findSessionFromCredential, mcpBearerScope,
} from "./request-access.js";
import { campaignIdForMutationRequest } from "./request-durability.js";
import { configuredBrowserOrigins, requestBrowserOrigins } from "./request-origin.js";
import { forbidden } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { sessionCredentialFromRequest } from "./session-transport-auth.js";
import type { StateStore } from "./store.js";

interface Delegation {
  userId: string;
  campaignId?: string;
  organizationId?: string;
  action: McpAction;
}
const delegation = new AsyncLocalStorage<Delegation>();

// Register before the replay guard. Authorization can change while a request
// waits for the writer, including between discovery and execution.
export function registerMcpGuards(app: FastifyInstance, store: StateStore) {
  const allowed = configuredBrowserOrigins();
  // A configured deployment must not trust an arbitrary Host header as
  // proof of origin. Local deployments can use a same-origin loopback URL.
  const configured = Boolean(process.env.OTTE_WEB_ORIGIN?.trim() || process.env.OTTE_PUBLIC_URL?.trim() || process.env.OTTE_CORS_ALLOWED_ORIGINS?.trim());
  const publicUrl = process.env.OTTE_PUBLIC_URL?.trim();
  if (publicUrl && URL.canParse(publicUrl)) {
    const url = new URL(publicUrl);
    if (["http:", "https:"].includes(url.protocol)) allowed.push(url.origin);
  }
  app.addHook("onRequest", (request, reply, done) => {
    if (request.routeOptions.url !== "/api/v1/mcp") return done();
    reply.header("cache-control", "no-store");
    const origin = request.headers.origin;
    if (origin !== undefined && !allowed.includes(origin) && (configured || !requestBrowserOrigins(request).includes(origin))) {
      void forbidden(reply, "Untrusted MCP origin.");
      return;
    }
    const credential = sessionCredentialFromRequest(undefined, request.headers);
    if (credential.status === "valid" && credential.source === "authorization" && credential.token.startsWith("otm_")) {
      return mcpBearerScope.run(hashSessionToken(credential.token), done);
    }
    done();
  });

  app.addHook("preHandler", async (request, reply) => {
    const context = delegation.getStore();
    if (!context) return;
    const { userId, campaignId, action } = context;
    const session = findSessionFromCredential(store, sessionCredentialFromRequest(undefined, request.headers));
    if (!session || session.userId !== userId || currentUserIdWithoutSessionTouch(store, request.headers) !== userId ||
        request.method !== action.method || request.routeOptions.url !== action.path.replace(/\{(\w+)\}/g, ":$1")) {
      return forbidden(reply, "Sign-in or action changed.");
    }
    const org = activeOrganizationIdForUser(store, userId, session.activeOrganizationId);
    if (org !== context.organizationId) return forbidden(reply, "Workspace changed.");
    if (workspaceActions.has(action.operation.operationId)) return;
    if (!campaignId) return forbidden(reply, "Campaign required.");
    const campaign = store.state.campaigns.find(row => row.id === campaignId);
    const routedCampaign = request.routeOptions.url === "/api/v1/chat/messages" && request.method === "GET"
      ? (request.query as { campaignId?: string }).campaignId
      : campaignIdForMutationRequest(store, request);
    if (!campaign || !canCampaign(store, userId, campaignId, "campaign.read") ||
        (campaign.organizationId && org !== campaign.organizationId) ||
        routedCampaign !== campaignId) {
      return forbidden(reply, "The requested action is outside the active campaign or sign-in.");
    }
  });
}

export function toolResult(output: unknown, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(output) ?? "null" }],
    structuredContent: isRecord(output) ? output : { data: output ?? null },
    isError,
  };
}

export function invalidInput(message: string) {
  return toolResult({ error: "invalid_tool_input", message }, true);
}

const validKey = new RegExp(retryKey.pattern);
function pathValue(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 &&
    value !== "." && value !== ".." && !/[/\\?#%\s\x00-\x1f]/.test(value) && !/[\ud800-\udfff]/u.test(value);
}

export async function dispatchAction(
  app: FastifyInstance, request: FastifyRequest, context: Delegation, input: Record<string, unknown>,
) {
  const { campaignId, action } = context;
  const { operation, method } = action;
  const credential = sessionCredentialFromRequest(undefined, request.headers);
  if (credential.status !== "valid" || !["authorization", "cookie", "x-session-token"].includes(credential.source)) {
    return toolResult({ error: "session_required" }, true);
  }
  const headers: Record<string, string> = { authorization: "Bearer " + credential.token };
  if (method !== "GET") {
    if (typeof input.idempotencyKey !== "string" || !validKey.test(input.idempotencyKey)) return invalidInput("Provide a unique idempotencyKey for this write.");
    headers["idempotency-key"] = "otte:mcp:" + input.idempotencyKey;
  } else if (input.idempotencyKey !== undefined) return invalidInput("Reads do not take a retry key.");

  const { path = {}, query = {}, body } = input;
  if (Object.keys(input).some(key => !["path", "query", "body", "idempotencyKey"].includes(key)) || !isRecord(path) || !isRecord(query)) {
    return invalidInput("Use only the fields in describe_action.");
  }
  const upload = operation.operationId === audioUploadAction;
  // The binary route can optionally replace a map background. Its query
  // parameters are deliberately unavailable to this audio-only adapter.
  if (upload && (input.query !== undefined || input.path !== undefined)) return invalidInput("Audio uploads accept only body and idempotencyKey.");
  const parameters = operation.parameters ?? [];
  let url = action.path;
  if (campaignId !== undefined && !pathValue(campaignId)) return invalidInput("Invalid campaign ID.");
  for (const [location, fields] of [["path", path], ["query", query]] as const) {
    for (const key of Object.keys(fields)) {
      if ((key === "campaignId" && campaignId !== undefined) || !parameters.some(p => p.in === location && p.name === key)) return invalidInput("Unexpected " + location + " field: " + key);
    }
  }
  const search = new URLSearchParams();
  for (const p of parameters) {
    if (p.in === "header") continue;
    const value = p.name === "campaignId" && campaignId !== undefined ? campaignId : (p.in === "path" ? path : query)[p.name];
    if (value === undefined && !p.required) continue;
    if (p.in === "path") {
      if (!pathValue(value)) return invalidInput("Invalid path field: " + p.name);
      url = url.replace("{" + p.name + "}", encodeURIComponent(value));
    } else {
      if (!["string", "boolean", "number"].includes(typeof value)) return invalidInput("Invalid query field: " + p.name);
      search.set(p.name, String(value));
    }
  }
  if (search.size) url += "?" + search;
  if (body === undefined && operation.requestBody?.required) return invalidInput("A body is required. See describe_action.");
  if (campaignId !== undefined && isRecord(body) && "campaignId" in body) return invalidInput("Supply campaignId only in the tool arguments.");
  let payload: Record<string, unknown> | Buffer | undefined;
  if (upload) {
    const audio = decodeAudioUpload(body);
    if (!audio) return invalidInput("Provide a matching MP3 or WAV filename, mimeType and up to 720 KiB of base64-encoded audio.");
    payload = audio.payload;
    Object.assign(headers, audio.headers);
  } else {
    if (body !== undefined && (!isRecord(body) || !operation.requestBody?.content["application/json"])) return invalidInput("Unexpected request body.");
    payload = operation.operationId === "postChatMessages" || operation.operationId === "postDiceRoll"
      ? { ...body, campaignId } : body;
  }

  // Never accept arbitrary request URLs, methods or headers from the agent.
  const response = await delegation.run(context, async () => await app.inject({
    method, url, headers, remoteAddress: request.ip,
    ...(payload ? { payload } : {}),
  }));
  const status = response.statusCode;
  if (status >= 500) return toolResult({ error: "action_failed", status }, true);
  if (response.body && !String(response.headers["content-type"]).includes("application/json")) {
    return toolResult({ error: "unsupported_response", status }, true);
  }
  const data: unknown = response.body ? response.json() : null;
  return toolResult({ status, replayed: response.headers["idempotency-replayed"] === "true", data }, status >= 300);
}
