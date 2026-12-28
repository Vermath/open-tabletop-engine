import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { nowIso } from "@open-tabletop/core";
import { rememberIdempotencyRecord } from "./recent-history.js";
import { idempotencyContextSymbol, type IdempotencyContext } from "./request-body-identity.js";
import { workerAuthorizationRequested } from "./worker-identity.js";
import { isRecord } from "./route-input.js";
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

/** Keep a terminal receipt even when a provider transcript or a signed link
 * prevents replaying the raw answer. Studio reloads the authoritative records
 * by ID. Retain only the fields it needs to finish an encounter's art steps. */
export function studioCompletionReceipt(response: string, status: number, sensitive: (value: unknown) => boolean): string {
  if (status >= 300) return JSON.stringify(status === 499
    ? { error: "ai_turn_cancelled", message: "Agent turn stopped by the user." }
    : { error: "ai_provider_error", message: "Generation failed. Review the provider status before retrying." });
  const body: unknown = JSON.parse(response);
  if (!isRecord(body)) throw new Error("Expected a Studio generation response");
  const text = (value: unknown, max = 256, fallback?: string) =>
    typeof value === "string" && value.length <= max && !sensitive(value) ? value : fallback;
  const summary = (value: unknown) => isRecord(value) && text(value.id)
    ? { id: value.id, status: text(value.status), updatedAt: text(value.updatedAt) } : undefined;
  const safeDetails = (value: unknown) => value && JSON.stringify(value).length <= 32_768 && !sensitive(value) ? value : undefined;
  const design = isRecord(body.design) ? body.design : undefined;
  return JSON.stringify({
    receiptKind: "studio_summary", status: "completed",
    proposalId: text(body.proposalId), proposalStatus: text(body.proposalStatus),
    assetId: text(body.assetId), sceneId: text(body.sceneId), tokenId: text(body.tokenId),
    proposal: summary(body.proposal), thread: summary(body.thread), memory: summary(body.memory),
    memories: Array.isArray(body.memories) ? body.memories.map(summary).filter(Boolean) : undefined,
    encounter: isRecord(body.encounter) ? {
      id: text(body.encounter.id), name: text(body.encounter.name, 256, "Encounter"),
      summary: text(body.encounter.summary, 4_096, ""),
    } : undefined,
    scene: isRecord(body.scene) ? { id: text(body.scene.id), name: text(body.scene.name, 256, "Scene") } : undefined,
    design: design ? {
      mapPrompt: text(design.mapPrompt, 8_192, "A top-down battle map for the encounter"),
      objectives: Array.isArray(design.objectives) ? design.objectives.map(item => text(item, 1024)).filter(Boolean) : [],
      monsters: Array.isArray(design.monsters) ? design.monsters.flatMap(item =>
        isRecord(item) && text(item.id) && typeof item.count === "number" ? [{ id: item.id, count: item.count }] : []) : [],
      rehearsal: safeDetails(design.rehearsal), monstersBefore: safeDetails(design.monstersBefore),
    } : undefined,
    plan: safeDetails(body.plan),
  });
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
