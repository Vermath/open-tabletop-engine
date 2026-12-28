import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { nowIso } from "@open-tabletop/core";
import { rememberIdempotencyRecord } from "./recent-history.js";
import { idempotencyContextSymbol, type IdempotencyContext } from "./request-body-identity.js";
import { workerAuthorizationRequested } from "./worker-identity.js";
import type { StateStore } from "./store.js";

const routes = new Set(["generate-audio-asset", "generate-map-asset", "generate-token-asset",
  "encounter-design", "session-recap", "memory/extract"].map(action => "/api/v1/campaigns/:campaignId/ai/" + action));

export function isStudioGeneration(request: FastifyRequest) {
  return request.method === "POST" && routes.has(request.routeOptions.url ?? "");
}

interface Generation {
  controller: AbortController;
  started: boolean;
  accepted(): void;
}

const dispatch = new AsyncLocalStorage<Generation>();
const operations = new WeakMap<FastifyRequest, Generation>();
export const studioOperation = (request: FastifyRequest) => operations.get(request);

export function runningGeneration(reply: FastifyReply) {
  return reply.code(202).header("Retry-After", "2").header("Cache-Control", "no-store")
    .send({ status: "running" });
}

/** Bind a pending receipt to the first durable provider phase. Do not acknowledge it until the flush succeeds. */
export function prepareGenerationReceipt(request: FastifyRequest, store: StateStore) {
  const operation = studioOperation(request);
  const context = Reflect.get(request, idempotencyContextSymbol) as IdempotencyContext | undefined;
  if (!operation || operation.started || !context) return;
  const at = nowIso();
  rememberIdempotencyRecord(store.state, {
    ...context, createdAt: at, updatedAt: at, statusCode: 202, contentType: "application/json",
    responseBody: JSON.stringify({ status: "running" }),
  });
  return () => {
    operation.started = true;
    operation.accepted();
  };
}

/**
 * An opted-in generation runs through the same Fastify route, permissions, revision
 * checks and durable phases on a transport independent of the relay's short HTTP
 * deadline. The outer request never executes the handler or stores a second receipt.
 */
export function registerStudioOperations(app: FastifyInstance) {
  const active = new Set<Generation>();
  app.addHook("onRequest", async request => {
    const operation = dispatch.getStore();
    if (operation && isStudioGeneration(request)) operations.set(request, operation);
  });
  app.addHook("preHandler", async (request, reply) => {
    if (!isStudioGeneration(request) || studioOperation(request) || workerAuthorizationRequested(request.headers)
        || request.headers["x-otte-replay-only"] !== undefined || request.headers["x-otte-cancel-generation"] !== undefined) return;
    if (typeof request.headers.prefer !== "string") return;
    const preference = /^respond-async(?:,\s*wait=(\d{1,2}))?$/i.exec(request.headers.prefer);
    if (!preference || !request.headers["idempotency-key"] || !request.body || typeof request.body !== "object"
        || !request.headers["content-type"]?.startsWith("application/json")) return;
    const waitMs = Math.min(Number(preference[1] ?? 0), 10) * 1_000;
    let accepted!: () => void;
    const prepared = new Promise<void>(resolve => { accepted = resolve; });
    const operation: Generation = { controller: new AbortController(), started: false, accepted };
    active.add(operation);
    const headers = { ...request.headers };
    delete headers.prefer;
    delete headers["content-length"];
    delete headers["transfer-encoding"];
    const finished = dispatch.run(operation, async () => {
      try {
        return await app.inject({
          method: "POST", url: request.url, headers, payload: JSON.stringify(request.body),
          remoteAddress: request.raw.socket.remoteAddress,
        });
      } finally {
        active.delete(operation);
      }
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const elapsed = new Promise<void>(resolve => { timer = setTimeout(resolve, waitMs); });
      const result = await Promise.race([finished, Promise.all([prepared, elapsed]).then(() => undefined)]);
      if (!result) return runningGeneration(reply);
      for (const name of ["content-type", "idempotency-replayed", "retry-after", "cache-control"]) {
        const value = result.headers[name];
        if (value !== undefined) reply.header(name, value);
      }
      return reply.code(result.statusCode).send(result.rawPayload);
    } finally {
      clearTimeout(timer);
    }
  });
  app.addHook("preClose", async () => {
    for (const operation of active) operation.controller.abort();
  });
}
