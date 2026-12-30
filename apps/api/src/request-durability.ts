import {
  type Campaign, type CampaignWebhookDelivery, type CampaignWebhookEnvelopeV1, type CampaignWebhookSubscription, type EngineEvent,
  type EngineState, nowIso, type PermissionName,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AsyncLocalStorage } from "node:async_hooks";
import { actorReviewReplayDenial, dndUndoPayloadForUser } from "./actor-review-access.js";
import { decodePathPart, hashSessionToken } from "./app-values.js";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import { normalizeArchiveImportError } from "./archive-operations.js";
import { releaseArchiveDestinations } from "./asset-reservations.js";
import { legacyUserHeaderEnabled } from "./auth-runtime-config.js";
import { isTokenOwnedByUser } from "./board-seat.js";
import { calculationOverrideReplayAllowed } from "./calculation-override-routes.js";
import { canCampaign, canReadSceneRecord, canScenePermission, canUpdateActorForUser } from "./campaign-record-access.js";
import { reviewedTablePost } from "./campaign-seat.js";
import { cardDeckReplayBody } from "./card-deck-routes.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { controlledCreatureMutationPayload } from "./controlled-creature-routes.js";
import { isStudioGeneration, prepareGenerationReceipt, runningGeneration, studioCompletionReceipt, studioOperation } from "./studio-operations.js";
import { supportsCreationCheck } from "./creation-identity.js";
import { detectionReplayAllowed } from "./detection-routes.js";
import { canReadTradeReceipt, isShopTrade } from "./dnd-shop.js";
import { canStageEncounter } from "./encounter-staging.js";
import { delegatesToApi, readOnlyTools } from "./mcp-catalog.js";
import { OperationsObservability } from "./operations-observability.js";
import { canManageOrganization } from "./organizations.js";
import { partyRestReplayAllowed } from "./party-rest-scope.js";
import { pluginReceiptRevision, stalePluginReceipt } from "./plugin-installation-guards.js";
import { createPreparedPreviewReader, privateActorReviews } from "./prepared-preview.js";
import { packReceiptBody, receiptBody } from "./receipt-body.js";
import { rememberIdempotencyRecord } from "./recent-history.js";
import {
  activeOrganizationIdForUser, authenticationClientIp, currentUserId, currentUserIdWithoutSessionTouch, findSessionFromCredential, isActiveUserId,
  isServerAdminUser, SESSION_LAST_SEEN_PERSIST_INTERVAL_MS, sessionFromRequest,
} from "./request-access.js";
import { type IdempotencyContext, idempotencyContextSymbol, matchesStoredBody, requestBodyHash } from "./request-body-identity.js";
import { editsTokenLinks, tokenMoveOnlyPatch, type TokenPatchBody } from "./request-patches.js";
import { tableForUser } from "./rollable-tables.js";
import { badRequest, conflict, forbidden, storageRecoveryBusy } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { envBoolean, envNumber } from "./runtime-settings.js";
import { canEditAnnotationGroup } from "./scene-annotations.js";
import { projectSceneResponseForUser, sceneReplayAllowed } from "./scene-payloads.js";
import { isTokenVisibleToUser } from "./scene-sight.js";
import { scimIdempotencyIdentityFromHeaders, scimIdempotencyRequestRepresentation, scimReplayResponseHeaders } from "./scim-routes.js";
import { sessionCredentialFromRequest } from "./session-transport-auth.js";
import { hashStableJson, stableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { replayCachedTablePost } from "./table-post.js";
import { canManageTokenFaces } from "./token-faces.js";
import { canUseLamp, isLampPatch } from "./token-lamp.js";
import { workerAuthorizationRequested, workerIdempotencyAuthorizationHash } from "./worker-identity.js";

const IDEMPOTENCY_MAX_KEY_LENGTH = 160;

const IDEMPOTENCY_MAX_RESPONSE_BYTES = 512 * 1024;

const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;

const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 600;

export const readPreparedPreview = createPreparedPreviewReader(idempotencyAuthorizationHash);

const idempotencyReplaySymbol = Symbol("otte.idempotencyReplay");

const idempotencySaveScopeSymbol = Symbol("otte.idempotencySaveScope");

const idempotencyFlightSymbol = Symbol("otte.idempotencyFlight");

const idempotencyPreparedRecordSymbol = Symbol("otte.idempotencyPreparedRecord");

const durableMutationScopeSymbol = Symbol("otte.durableMutationScope");

const durableMutationReleaseSymbol = Symbol("otte.durableMutationRelease");

const durableMutationAbortedSymbol = Symbol("otte.durableMutationAborted");

const durableMutationCommittedSymbol = Symbol("otte.durableMutationCommitted");

const durableMutationFinalizedSymbol = Symbol("otte.durableMutationFinalized");

export const mutationEventScopeSymbol = Symbol("otte.mutationEventScope");

const phasedMutationResponseReleaseSymbol = Symbol("otte.phasedMutationResponseRelease");

export const archiveImportAssetRestoreSymbol = Symbol("otte.archiveImportAssetRestore");

export const archiveImportStateSnapshotSymbol = Symbol("otte.archiveImportStateSnapshot");

export const archiveImportAbortControllerSymbol = Symbol("otte.archiveImportAbortController");

export const archiveStreamAuthenticatedUserSymbol = Symbol("otte.archiveStreamAuthenticatedUser");

interface IdempotencyIdentity {
  userId: string;
  authorizationHash: string;
}

interface IdempotencySaveScope {
  request: FastifyRequest;
  deferSaves: boolean;
  saveRequested: boolean;
}

export type PreparedCampaignWebhookDispatch = { webhookEvent: CampaignWebhookEnvelopeV1; subscriptions: CampaignWebhookSubscription[]; deliveries: CampaignWebhookDelivery[]; automatic: boolean };

export type EngineEventDispatchOptions = Omit<BufferedEngineEvent, "event"> & { background?: boolean };

export type BufferedEngineEvent = {
  event: EngineEvent;
  excludedPluginIds?: ReadonlySet<string>;
  /** Kept outside the event so former audiences never enter payloads, webhooks or plugins. */
  refreshFor?: (userId: string) => boolean;
};

export interface MutationEventScope {
  request?: FastifyRequest;
  active: boolean;
  events: BufferedEngineEvent[];
  /** Map animations. Shown just ahead of the committed events, and lost with a discarded change. */
  moments: Array<() => void>;
  manual: PreparedCampaignWebhookDispatch[];
  fork(): MutationEventScope;
  prepare(): void;
  publish(): void;
  discard(): void;
}

export const mutationEventScopes = new AsyncLocalStorage<MutationEventScope>();

interface IdempotencyFinalizer {
  prepareSave(request: FastifyRequest): void;
  settle(request: FastifyRequest, committed: boolean): void;
}

interface DurableMutationScope {
  fallbackSnapshot?: EngineState;
  rolledBack: boolean;
}

export class DurableMutationCoordinator {
  private tail = Promise.resolve();
  readonly storage = new StorageMutationCoordinator(this);

  // Only explicit owners count. Background work may inherit the request's
  // async context and must queue normally after the response commits.
  private readonly owners = new WeakSet<FastifyRequest>();

  async acquire(request?: FastifyRequest): Promise<() => void> {
    if (request) {
      if (this.owners.has(request)) throw new Error("A request cannot acquire its own durable mutation gate twice");
      this.owners.add(request);
    }
    const previous = this.tail;
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    this.tail = previous.then(
      () => gate,
      () => gate,
    );
    await previous;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (request) this.owners.delete(request);
      releaseGate();
    };
  }

  async runExclusive<T>(operation: () => Promise<T> | T, request?: FastifyRequest): Promise<T> {
    const release = await this.acquire(request);
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

/** Storage checkpoints must include earlier book uploads, even while a codec
 * runs outside the writer. Keep later requests behind the checkpoint. Existing
 * owners must still be able to reacquire the writer to commit or roll back. */
class StorageMutationCoordinator {
  readonly beyondOwners = new Map<string, { tail: Promise<void>; receipts: Map<string, Promise<void>> }>();
  private readonly objectPreparations = new Set<Promise<void>>();
  private waiting?: Promise<void>;

  constructor(private readonly writer: DurableMutationCoordinator) {}

  beginObjectPreparation(): () => void {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    this.objectPreparations.add(done);
    return () => {
      this.objectPreparations.delete(done);
      finish();
    };
  }

  /** Register scheduled storage work in the same order as uploads. A
   * checkpoint already waiting on uploads must finish before this starts. */
  async prepareObjects<T>(prepare: () => T) {
    const release = await this.acquireRequest();
    try {
      return { work: prepare(), finish: this.beginObjectPreparation() };
    } finally {
      release();
    }
  }

  acquireRequest(request?: FastifyRequest): Promise<() => void> {
    if (request?.method === "POST" && request.routeOptions.url === "/api/v1/admin/storage/restore") return this.acquireStorage(request);
    return this.waiting ? this.waiting.then(() => this.writer.acquire(request)) : this.writer.acquire(request);
  }

  private async acquireStorage(request?: FastifyRequest): Promise<() => void> {
    const previous = this.waiting;
    let open!: () => void;
    const turn = new Promise<void>((resolve) => { open = resolve; });
    this.waiting = turn;
    try {
      if (previous) await previous;
      // Take our place in the original queue before reading the reservations.
      // An earlier upload may still be waiting to register its owner.
      const release = await this.writer.acquire(request);
      if (!this.beyondOwners.size && !this.objectPreparations.size) return release;
      const owners = [...this.objectPreparations, ...Array.from(this.beyondOwners.values(), ({ tail }) => tail)];
      release();
      await Promise.all(owners);
      return await this.writer.acquire(request);
    } finally {
      if (this.waiting === turn) this.waiting = undefined;
      open();
    }
  }

  async runExclusive<T>(operation: () => Promise<T> | T): Promise<T> {
    const release = await this.acquireStorage();
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

export class StorageRecoveryMaintenanceGate {
  private active = false;

  get isActive(): boolean {
    return this.active;
  }

  begin(): (() => void) | undefined {
    if (this.active) return undefined;
    this.active = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = false;
    };
  }
}

type IdempotencyRecord = EngineState["idempotencyRecords"][number];

interface IdempotencyFlight {
  generation?: ReturnType<typeof studioOperation>;
  context: IdempotencyContext;
  completion: Promise<IdempotencyRecord | undefined>;
  resolve: (record: IdempotencyRecord | undefined) => void;
  settled: boolean;
}

export interface RateLimitConfig {
  enabled: boolean;
  windowMs: number;
  maxRequests: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function registerRateLimit(app: FastifyInstance, store: StateStore, config: RateLimitConfig): void {
  if (!config.enabled) return;
  const maxRequests = Math.max(1, Math.floor(config.maxRequests));
  const windowMs = Math.max(1000, Math.floor(config.windowMs));
  const maxBuckets = Math.max(1_000, maxRequests * 20);
  const buckets = new Map<string, RateLimitBucket>();

  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "OPTIONS" || studioOperation(request)) return;
    const now = Date.now();
    pruneExpiredRateLimitBuckets(buckets, now, 64);
    const key = rateLimitKey(store, request);
    const existing = buckets.get(key);
    const bucket = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    if (existing) buckets.delete(key);
    buckets.set(key, bucket);
    while (buckets.size > maxBuckets) {
      const oldestKey = buckets.keys().next().value as string | undefined;
      if (!oldestKey) break;
      buckets.delete(oldestKey);
    }

    const resetSeconds = Math.ceil(bucket.resetAt / 1000);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    const remaining = Math.max(0, maxRequests - bucket.count);
    reply.header("X-RateLimit-Limit", String(maxRequests));
    reply.header("X-RateLimit-Remaining", String(remaining));
    reply.header("X-RateLimit-Reset", String(resetSeconds));

    if (bucket.count <= maxRequests) return;
    reply.header("Retry-After", String(retryAfterSeconds));
    return reply.code(429).send({ error: "rate_limited", message: `Rate limit exceeded. Retry after ${retryAfterSeconds} seconds.`, details: { limit: maxRequests, windowSeconds: Math.ceil(windowMs / 1000), resetAt: new Date(bucket.resetAt).toISOString() } });
  });

  app.addHook("onClose", async () => {
    buckets.clear();
  });
}

export function rateLimitConfigFromEnv(): RateLimitConfig {
  const windowSeconds = envNumber("OTTE_RATE_LIMIT_WINDOW_SECONDS") ?? DEFAULT_RATE_LIMIT_WINDOW_MS / 1000;
  const maxRequests = envNumber("OTTE_RATE_LIMIT_MAX_REQUESTS") ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS;
  return { enabled: envBoolean("OTTE_RATE_LIMIT_ENABLED", process.env.NODE_ENV === "production"), windowMs: windowSeconds * 1000, maxRequests };
}

function pruneExpiredRateLimitBuckets(buckets: Map<string, RateLimitBucket>, now: number, budget: number): void {
  let inspected = 0;
  for (const [key, bucket] of buckets) {
    if (inspected++ >= budget) break;
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function rateLimitKey(store: StateStore, request: FastifyRequest): string {
  const session = findSessionFromCredential(store, sessionCredentialFromRequest(undefined, request.headers));
  const identity = session && isActiveUserId(store, session.userId) ? `user:${session.userId}` : `ip:${rateLimitIp(request)}`;
  const routePattern = request.routeOptions.url ?? request.url.split("?")[0] ?? request.url;
  return `${request.method.toUpperCase()}:${routePattern}:${identity}`;
}

function rateLimitIp(request: FastifyRequest): string {
  return authenticationClientIp(request);
}

type SharedMutationRevisionRecord = { id: string; updatedAt: string };

type SharedMutationRevisionDescriptor = { methods: ReadonlySet<string>; pattern: RegExp; collection: keyof Pick<EngineState, "campaigns" | "members" | "invites" | "worlds" | "scenes" | "tokens" | "actors" | "items" | "handouts" | "encounters" | "combats" | "contentImports" | "campaignWebhooks" | "fogPresets" | "assets" | "diceMacros" | "audioTracks" | "chat" | "proposals" | "aiMemory" | "aiToolCalls">; resourceType: string; expectedFrom?: "body" | "query" };

const sharedMutationRevisionDescriptors: readonly SharedMutationRevisionDescriptor[] = [
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/(?:worlds|scenes|actors|items|handouts|encounters|combats(?:\/start)?)$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/proposals$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/ai\/(?:threads|memory(?:\/extract)?|session-recap|encounter-design|generate-map-asset|generate-token-asset|generate-audio-asset)$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/content-imports\/pdf\/ai$/, collection: "campaigns", resourceType: "campaign", expectedFrom: "query" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/([^/]+)\/tokens(?:\/art)?$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/([^/]+)\/compendium-monster-placements(?:\/[^/]+\/history)?$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/([^/]+)\/encounter-monster-placements$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/(?:archive|restore)$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/worlds\/([^/]+)$/, collection: "worlds", resourceType: "world" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/scenes\/([^/]+)$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/([^/]+)\/(?:undo|fog\/undo|fog\/apply-preset)$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/scenes\/([^/]+)\/(?:annotations|fog|walls|lights|difficult-terrain|cover-overrides|delegations)(?:\/[^/]+)?$/, collection: "scenes", resourceType: "scene" },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/tokens\/([^/]+)(?:\/target)?$/, collection: "tokens", resourceType: "token" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/actors\/([^/]+)$/, collection: "actors", resourceType: "actor" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/items\/([^/]+)$/, collection: "items", resourceType: "item" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/handouts\/([^/]+)$/, collection: "handouts", resourceType: "handout" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/encounters\/([^/]+)$/, collection: "encounters", resourceType: "encounter" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/combats\/([^/]+)$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/([^/]+)\/initiative\/roll-npcs$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["PATCH"]), pattern: /^\/api\/v1\/combats\/([^/]+)\/combatants\/[^/]+$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/combats\/([^/]+)\/environment-mechanics(?:\/[^/]+(?:\/trigger)?)?$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/([^/]+)\/effects\/advance$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/([^/]+)\/actions\/[^/]+\/reject$/, collection: "combats", resourceType: "combat" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/members\/([^/]+)$/, collection: "members", resourceType: "campaign_member" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/invites\/([^/]+)\/revoke$/, collection: "invites", resourceType: "campaign_invite" },
  { methods: new Set(["PATCH"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/([^/]+)$/, collection: "campaignWebhooks", resourceType: "campaign_webhook" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/([^/]+)\/(?:disable|test)$/, collection: "campaignWebhooks", resourceType: "campaign_webhook" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/([^/]+)\/deliveries\/[^/]+\/retry$/, collection: "campaignWebhooks", resourceType: "campaign_webhook" },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/([^/]+)$/, collection: "campaignWebhooks", resourceType: "campaign_webhook" },
  { methods: new Set(["POST", "DELETE"]), pattern: /^\/api\/v1\/content-imports\/([^/]+)(?:\/(?:apply|rollback))?$/, collection: "contentImports", resourceType: "content_import" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/plugins\/[^/]+\/install$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/([^/]+)\/systems\/[^/]+\/install$/, collection: "campaigns", resourceType: "campaign" },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/systems\/[^/]+\/actors\/([^/]+)\/conditions\/[^/]+$/, collection: "actors", resourceType: "actor" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/systems\/[^/]+\/actors\/([^/]+)\/attunement$/, collection: "actors", resourceType: "actor" },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/fog-presets\/([^/]+)$/, collection: "fogPresets", resourceType: "fog_preset" },
  { methods: new Set(["PATCH"]), pattern: /^\/api\/v1\/assets\/([^/]+)(?:\/lifecycle)?$/, collection: "assets", resourceType: "asset" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/dice-macros\/([^/]+)$/, collection: "diceMacros", resourceType: "dice_macro" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/audio\/([^/]+)$/, collection: "audioTracks", resourceType: "audio_track" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/chat\/messages\/([^/]+)(?:\/moderation)?$/, collection: "chat", resourceType: "chat_message" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/proposals\/([^/]+)\/(?:approve|reject|apply|revert)$/, collection: "proposals", resourceType: "proposal" },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/ai\/memory\/([^/]+)$/, collection: "aiMemory", resourceType: "ai_memory" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/ai\/memory\/([^/]+)\/(?:approve|reject)$/, collection: "aiMemory", resourceType: "ai_memory" },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/ai\/tool-calls\/([^/]+)\/retry$/, collection: "aiToolCalls", resourceType: "ai_tool_call" },
] as const;

// The router has already decoded the static segments. Rebuild the path
// from that match and its actual parameters for revision and replay rules.
function matchedPath(request: FastifyRequest): string {
  const params = isRecord(request.params) ? request.params : {};
  return request.routeOptions.url?.replace(/:(\w+)/g, (part, key: string) =>
    typeof params[key] === "string" ? encodeURIComponent(params[key]) : part) ?? "";
}

export function registerSharedMutationConcurrencyGuard(app: FastifyInstance, store: StateStore): void {
  app.addHook("preHandler", async (request, reply) => {
    if (reply.sent) return;
    const method = request.method.toUpperCase();
    const pathname = matchedPath(request);
    if (!sharedMutationRevisionDescriptors.some(descriptor => descriptor.methods.has(method) && descriptor.pattern.test(pathname))) return;
    // Route handlers own authentication and must retain their uniform 401
    // contract. Concurrency preconditions are meaningful only after a caller
    // has resolved to an active user.
    if (!currentUserId(store, request.headers)) return;
    for (const descriptor of sharedMutationRevisionDescriptors) {
      if (!descriptor.methods.has(method)) continue;
      const match = descriptor.pattern.exec(pathname);
      if (!match?.[1]) continue;
      const id = decodePathPart(match[1]);
      const records = store.state[descriptor.collection] as SharedMutationRevisionRecord[];
      const record = records.find((candidate) => candidate.id === id);
      if (!record) return;
      if (!sharedMutationCallerMayMutate(store, currentUserId(store, request.headers)!, pathname, method, record, request.body)) return;
      if (!opaqueHeaderText(request.headers["idempotency-key"])) {
        return badRequest(reply, "Shared state mutations require an Idempotency-Key header");
      }
      const query = new URL(request.url, "http://localhost").searchParams;
      const body = isRecord(request.body) ? request.body : {};
      const expectedUpdatedAt = descriptor.expectedFrom === "query" || method === "DELETE" ? (query.get("expectedUpdatedAt") ?? (typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined)) : typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : (query.get("expectedUpdatedAt") ?? undefined);
      if (!expectedUpdatedAt?.trim()) {
        return badRequest(reply, `${descriptor.resourceType} mutations require expectedUpdatedAt`);
      }
      if (!Number.isFinite(Date.parse(expectedUpdatedAt))) {
        return badRequest(reply, `${descriptor.resourceType} expectedUpdatedAt must be a valid date-time`);
      }
      if (expectedUpdatedAt !== record.updatedAt) {
        return reply.code(409).send({ error: "conflict", code: "stale_write", message: `${descriptor.resourceType} changed after it was loaded. Review the current revision and retry.`, resourceType: descriptor.resourceType, resourceId: record.id, expectedUpdatedAt, currentUpdatedAt: record.updatedAt, current: { id: record.id, updatedAt: record.updatedAt } });
      }
      return;
    }
  });
}

function sharedMutationCallerMayMutate(store: StateStore, userId: string, pathname: string, method: string, record: SharedMutationRevisionRecord, body: unknown): boolean {
  const campaignPermission = (campaignId: string | undefined, permission: PermissionName): boolean => Boolean(campaignId && canCampaign(store, userId, campaignId, permission));
  const campaignRecord = store.state.campaigns.find((campaign) => campaign.id === record.id);
  if (campaignRecord) {
    if (/\/ai\/threads$/.test(pathname)) return campaignPermission(record.id, "ai.use");
    if (/\/ai\/memory(?:\/extract)?$/.test(pathname)) return campaignPermission(record.id, "ai.proposeChanges");
    if (/\/ai\/session-recap$/.test(pathname)) return campaignPermission(record.id, "ai.proposeChanges") && campaignPermission(record.id, "journal.create");
    if (/\/ai\/encounter-design$/.test(pathname)) return campaignPermission(record.id, "ai.proposeChanges") && campaignPermission(record.id, "combat.manage") && campaignPermission(record.id, "scene.create") && campaignPermission(record.id, "actor.create") && campaignPermission(record.id, "token.create");
    if (/\/ai\/generate-(?:map|token|audio)-asset$/.test(pathname)) return campaignPermission(record.id, "ai.proposeChanges");
    if (/\/content-imports\/pdf\/ai$/.test(pathname)) return campaignPermission(record.id, "campaign.update") && campaignPermission(record.id, "ai.proposeChanges");
    if (/\/worlds$/.test(pathname)) return campaignPermission(record.id, "world.create");
    if (/\/scenes$/.test(pathname)) return campaignPermission(record.id, "scene.create");
    if (/\/actors$/.test(pathname)) return campaignPermission(record.id, "actor.create");
    if (/\/items$/.test(pathname)) return campaignPermission(record.id, "actor.update");
    if (/\/handouts$/.test(pathname)) return campaignPermission(record.id, "handout.create");
    if (/\/encounters$/.test(pathname)) return campaignPermission(record.id, "combat.manage");
    if (/\/combats(?:\/start)?$/.test(pathname)) return campaignPermission(record.id, "combat.manage");
    if (/\/plugins\/[^/]+\/install$/.test(pathname)) return campaignPermission(record.id, "plugin.install");
    if (/\/systems\/[^/]+\/install$/.test(pathname)) return campaignPermission(record.id, "campaign.update");
    if (/\/(?:archive|restore)$/.test(pathname)) return campaignPermission(record.id, "campaign.update");
    return campaignPermission(record.id, method === "DELETE" ? "campaign.delete" : "campaign.update");
  }
  const member = store.state.members.find((candidate) => candidate.id === record.id);
  if (member) return campaignPermission(member.campaignId, "campaign.update");
  const invite = store.state.invites.find((candidate) => candidate.id === record.id);
  if (invite) return campaignPermission(invite.campaignId, "campaign.update") || Boolean(store.state.campaigns.find((campaign) => campaign.id === invite.campaignId)?.organizationId && canManageOrganization(store, store.state.campaigns.find((campaign) => campaign.id === invite.campaignId)!.organizationId!, userId));
  const world = store.state.worlds.find((candidate) => candidate.id === record.id);
  if (world) return campaignPermission(world.campaignId, method === "DELETE" ? "world.delete" : "world.update");
  const scene = store.state.scenes.find((candidate) => candidate.id === record.id);
  if (scene) {
    if (method === "PATCH" && pathname.endsWith("/annotations")) return canEditAnnotationGroup(store, userId, scene);
    if (scene.levels && !canReadSceneRecord(store, userId, scene)) return false;
    if (/\/compendium-monster-placements(?:\/[^/]+\/history)?$/.test(pathname)) {
      const undo = pathname.endsWith("/history") && isRecord(body) && body.direction === "undo";
      return canReadSceneRecord(store, userId, scene) && campaignPermission(scene.campaignId, undo ? "actor.delete" : "actor.create") && campaignPermission(scene.campaignId, undo ? "token.delete" : "token.create");
    }
    if (/\/encounter-monster-placements$/.test(pathname)) {
      return campaignPermission(scene.campaignId, "actor.create") && campaignPermission(scene.campaignId, "token.create") &&
        campaignPermission(scene.campaignId, "combat.manage") && (!isRecord(body) || body.expectedEncounterUpdatedAt === undefined || canStageEncounter(store, userId, scene));
    }
    if (pathname.endsWith("/tokens/art")) return canReadSceneRecord(store, userId, scene) && campaignPermission(scene.campaignId, "token.create");
    if (/\/tokens$/.test(pathname)) return campaignPermission(scene.campaignId, "token.create");
    if (/\/delegations(?:\/|$)/.test(pathname)) return campaignPermission(scene.campaignId, "scene.update");
    if (method === "DELETE" && /^\/api\/v1\/scenes\/[^/]+$/.test(pathname)) return campaignPermission(scene.campaignId, "scene.delete");
    if (/\/fog(?:\/|$)/.test(pathname)) return campaignPermission(scene.campaignId, "token.reveal") || campaignPermission(scene.campaignId, "scene.update");
    return canScenePermission(store, userId, scene, "scene.update");
  }
  const token = store.state.tokens.find((candidate) => candidate.id === record.id);
  if (token) {
    const floor = store.state.scenes.find((candidate) => candidate.id === token.sceneId);
    if ((floor?.levels || (method === "PATCH" && editsTokenLinks(body))) &&
        (!floor || !canReadSceneRecord(store, userId, floor) || !isTokenVisibleToUser(store, userId, floor.campaignId, token))) return false;
    const campaignId = floor?.campaignId;
    if (/\/target$/.test(pathname)) return campaignPermission(campaignId, "token.read");
    if (method === "DELETE") return campaignPermission(campaignId, "token.delete");
    const patch = isRecord(body) ? body : {};
    if (patch.faceChange !== undefined) return Boolean(floor && canManageTokenFaces(store, userId, floor.campaignId) &&
      canReadSceneRecord(store, userId, floor) && isTokenVisibleToUser(store, userId, floor.campaignId, token));
    if (isLampPatch(patch)) return Boolean(floor && canReadSceneRecord(store, userId, floor) &&
      isTokenVisibleToUser(store, userId, floor.campaignId, token) &&
      canUseLamp(store, userId, floor.campaignId, token, patch, isTokenOwnedByUser(store, userId, token)));
    const moveOnly = (patch.x !== undefined || patch.y !== undefined) && tokenMoveOnlyPatch(patch as TokenPatchBody);
    return campaignPermission(campaignId, moveOnly ? "token.move" : "token.update");
  }
  const fogPreset = store.state.fogPresets.find((candidate) => candidate.id === record.id);
  if (fogPreset) return campaignPermission(fogPreset.campaignId, "token.reveal");
  const asset = store.state.assets.find((candidate) => candidate.id === record.id);
  if (asset) return campaignPermission(asset.campaignId, "scene.update");
  const macro = store.state.diceMacros.find((candidate) => candidate.id === record.id);
  if (macro) return campaignPermission(macro.campaignId, "campaign.update");
  const track = store.state.audioTracks.find((candidate) => candidate.id === record.id);
  if (track) return campaignPermission(track.campaignId, "scene.update");
  const message = store.state.chat.find((candidate) => candidate.id === record.id);
  if (message) {
    if (method === "PATCH" && !pathname.endsWith("/moderation")) {
      return message.userId === userId ? campaignPermission(message.campaignId, "chat.write") : campaignPermission(message.campaignId, "chat.moderate");
    }
    return campaignPermission(message.campaignId, "chat.moderate");
  }
  const contentImport = store.state.contentImports.find((candidate) => candidate.id === record.id);
  if (contentImport) return campaignPermission(contentImport.campaignId, "campaign.update");
  const webhook = store.state.campaignWebhooks.find((candidate) => candidate.id === record.id);
  if (webhook) return campaignPermission(webhook.campaignId, "campaign.update");
  const actor = store.state.actors.find((candidate) => candidate.id === record.id);
  if (actor) {
    if (method !== "DELETE") return canUpdateActorForUser(store, userId, actor);
    return campaignPermission(actor.campaignId, "actor.delete") || (actor.ownerUserId === userId && campaignPermission(actor.campaignId, "actor.updateOwned"));
  }
  const item = store.state.items.find((candidate) => candidate.id === record.id);
  if (item) {
    const owner = item.actorId ? store.state.actors.find((candidate) => candidate.id === item.actorId) : undefined;
    if (method === "DELETE") return campaignPermission(item.campaignId, "actor.delete") || Boolean(owner?.ownerUserId === userId && campaignPermission(item.campaignId, "actor.updateOwned"));
    return campaignPermission(item.campaignId, "actor.update") || Boolean(owner?.ownerUserId === userId && campaignPermission(item.campaignId, "actor.updateOwned"));
  }
  const handout = store.state.handouts.find((candidate) => candidate.id === record.id);
  if (handout) return campaignPermission(handout.campaignId, method === "DELETE" ? "handout.delete" : "handout.update");
  const encounter = store.state.encounters.find((candidate) => candidate.id === record.id);
  if (encounter) return campaignPermission(encounter.campaignId, "combat.manage");
  const combat = store.state.combats.find((candidate) => candidate.id === record.id);
  if (combat) return campaignPermission(combat.campaignId, "combat.manage");
  const memory = store.state.aiMemory.find((candidate) => candidate.id === record.id);
  if (memory) return campaignPermission(memory.campaignId, "ai.applyChanges");
  const toolCall = store.state.aiToolCalls.find((candidate) => candidate.id === record.id);
  if (toolCall) {
    const campaignId = store.state.aiThreads.find((thread) => thread.id === toolCall.threadId)?.campaignId;
    return campaignPermission(campaignId, "ai.proposeChanges");
  }
  const proposal = store.state.proposals.find((candidate) => candidate.id === record.id);
  if (proposal) return campaignPermission(proposal.campaignId, "ai.applyChanges");
  return false;
}

export function registerArchivedCampaignMutationGuard(app: FastifyInstance, store: StateStore): void {
  app.addHook("preHandler", async (request, reply) => {
    if (reply.sent || ["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return;
    if (archivedCampaignMutationIsExempt(request)) return;
    const campaignId = campaignIdForMutationRequest(store, request);
    if (!campaignId) return;
    const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId);
    if (!campaign?.archivedAt) return;
    return reply.code(409).send({ error: "campaign_archived", code: "campaign_read_only", campaignId: campaign.id, archivedAt: campaign.archivedAt, message: "Archived campaigns are read-only. Restore the campaign before making changes." });
  });
}

function archivedCampaignMutationIsExempt(request: FastifyRequest): boolean {
  const path = request.routeOptions.url ?? "";
  if (path === "/api/v1/import/campaign" || path.startsWith("/api/v1/import/campaign/")) return true;
  if (/^\/api\/v1\/campaigns\/[^/]+\/restore$/.test(path)) return true;
  if (/^\/api\/v1\/assets\/[^/]+\/delivery-url$/.test(path)) return true;
  if (/^\/api\/v1\/campaigns\/[^/]+\/assets\/delivery-urls$/.test(path)) return true;
  if (/\/rules-preview$/.test(path)) return true;
  if (/\/encounter-plan$/.test(path)) return !isRecord(request.body) || request.body.createEncounter !== true;
  return false;
}

export function campaignIdForMutationRequest(store: StateStore, request: FastifyRequest): string | undefined {
  const params = isRecord(request.params) ? request.params : {};
  const body = isRecord(request.body) ? request.body : {};
  const directCampaignId = normalizeNonEmptyString(params.campaignId);
  if (directCampaignId) return directCampaignId;

  const path = request.routeOptions.url ?? "";
  const recordCampaignId = (param: string, records: Array<{ id: string; campaignId: string }>): string | undefined => {
    const id = normalizeNonEmptyString(params[param]);
    return id ? records.find((record) => record.id === id)?.campaignId : undefined;
  };
  const directRecordCampaignId =
    recordCampaignId("recordId", store.state.worldRecords) ??
    recordCampaignId("relationId", store.state.worldRelations) ??
    recordCampaignId("worldId", store.state.worlds) ?? recordCampaignId("sceneId", store.state.scenes) ?? recordCampaignId("assetId", store.state.assets) ?? recordCampaignId("actorId", store.state.actors) ?? recordCampaignId("itemId", store.state.items) ?? recordCampaignId("entryId", store.state.journals) ?? recordCampaignId("handoutId", store.state.handouts) ?? recordCampaignId("messageId", store.state.chat) ?? recordCampaignId("rollId", store.state.rolls) ?? recordCampaignId("macroId", store.state.diceMacros) ?? recordCampaignId("trackId", store.state.audioTracks) ?? recordCampaignId("encounterId", store.state.encounters) ?? recordCampaignId("combatId", store.state.combats) ?? recordCampaignId("proposalId", store.state.proposals) ?? recordCampaignId("importId", store.state.contentImports) ?? recordCampaignId("factId", store.state.aiMemory) ?? recordCampaignId("threadId", store.state.aiThreads);
  if (directRecordCampaignId) return directRecordCampaignId;

  if (path.startsWith("/api/v1/calculation-overrides/")) return recordCampaignId("overrideId", store.state.calculationOverrides);
  const tokenId = normalizeNonEmptyString(params.tokenId);
  if (tokenId) {
    const token = store.state.tokens.find((candidate) => candidate.id === tokenId);
    const campaignId = token ? store.state.scenes.find((scene) => scene.id === token.sceneId)?.campaignId : undefined;
    if (campaignId) return campaignId;
  }
  const inviteId = normalizeNonEmptyString(params.inviteId);
  if (inviteId) {
    const campaignId = store.state.invites.find((invite) => invite.id === inviteId)?.campaignId;
    if (campaignId) return campaignId;
  }
  if (path === "/api/v1/invites/accept") {
    const inviteToken = normalizeNonEmptyString(body.token);
    const campaignId = inviteToken ? store.state.invites.find((invite) => invite.tokenHash === hashSessionToken(inviteToken))?.campaignId : undefined;
    if (campaignId) return campaignId;
  }
  if (path.startsWith("/api/v1/campaign-sessions/")) {
    const sessionId = normalizeNonEmptyString(params.sessionId);
    const campaignId = sessionId ? store.state.campaignSessions.find((session) => session.id === sessionId)?.campaignId : undefined;
    if (campaignId) return campaignId;
  }
  const toolCallId = normalizeNonEmptyString(params.toolCallId);
  if (toolCallId) {
    const threadId = store.state.aiToolCalls.find((call) => call.id === toolCallId)?.threadId;
    const campaignId = threadId ? store.state.aiThreads.find((thread) => thread.id === threadId)?.campaignId : undefined;
    if (campaignId) return campaignId;
  }
  // Body hints must never override a routed entity's real campaign.
  return normalizeNonEmptyString(body.campaignId);
}

// An injected API request owns its own writer and replay record. Holding
// either in the transport while awaiting that request would deadlock it.
function isMcpDispatch(request: FastifyRequest): boolean {
  return request.routeOptions.url === "/api/v1/mcp" && isRecord(request.body) &&
    request.body.method === "tools/call" && isRecord(request.body.params) && delegatesToApi(request.body.params.name);
}

function isLiveCapture(request: FastifyRequest): boolean {
  if (request.method !== "POST") return false;
  if (request.routeOptions.url === "/api/v1/agent/board-captures/:captureHandle") return true;
  return request.routeOptions.url === "/api/v1/mcp" && isRecord(request.body) &&
    request.body.method === "tools/call" && isRecord(request.body.params) && request.body.params.name === "capture_board_view";
}

function requestUsesPhasedAiMutation(request: FastifyRequest): boolean {
  if (request.method.toUpperCase() !== "POST") return false;
  const path = request.routeOptions.url ?? "";
  return [
    /^\/api\/v1\/admin\/ai\/sign-in$/,
    /^\/api\/v1\/campaigns\/[^/]+\/content-imports\/pdf\/ai$/,
    /^\/api\/v1\/campaigns\/[^/]+\/ai\/(?:threads|memory\/extract|session-recap|encounter-design|generate-map-asset|generate-token-asset|generate-audio-asset)$/,
  ].some((pattern) => pattern.test(path));
}

function requestUsesPhasedAuthMutation(request: FastifyRequest): boolean {
  const method = request.method.toUpperCase();
  const path = request.routeOptions.url ?? "";
  if (method === "POST" && [
    "/api/v1/auth/bootstrap",
    "/api/v1/auth/login",
    "/api/v1/auth/register",
    "/api/v1/auth/password-reset/confirm",
    "/api/v1/auth/password/change",
    "/api/v1/auth/mfa/totp/enroll",
    "/api/v1/auth/oidc/start",
    "/api/v1/invites/accept",
  ].includes(path)) return true;
  if (method === "DELETE" && path === "/api/v1/auth/mfa/totp") return true;
  // Fastify routes HEAD through the GET handlers, including discovery and
  // the durable login phases when the caller already has a stale session.
  return (method === "GET" || method === "HEAD") &&
    (path === "/api/v1/auth/oidc/start" || path === "/api/v1/auth/oidc/callback");
}

function requestUsesPhasedMutation(request: FastifyRequest): boolean {
  return isLiveCapture(request) || isMcpDispatch(request) || requestUsesPhasedAiMutation(request) || requestUsesPhasedAuthMutation(request) || requestUsesPhasedStorageMutation(request) || requestUsesPhasedPluginRegistryMutation(request);
}

function isWorkerReadDispatch(request: FastifyRequest): boolean {
  return (request.method === "GET" || request.method === "HEAD") &&
    ["/api/v1/campaigns/:campaignId/export", "/api/v1/campaigns/:campaignId/export/stream",
      "/api/v1/campaigns/:campaignId/dogfood-report-bundle"].includes(request.routeOptions.url ?? "") &&
    workerAuthorizationRequested(request.headers);
}

function requestUsesPhasedStorageMutation(request: FastifyRequest): boolean {
  if (isWorkerReadDispatch(request)) return true;
  if (request.method.toUpperCase() !== "POST") return false;
  return ["/api/v1/admin/storage/backup", "/api/v1/admin/storage/restore-drill"].includes(request.routeOptions.url ?? "");
}

function requestUsesPhasedPluginRegistryMutation(request: FastifyRequest): boolean {
  if (request.method.toUpperCase() !== "POST") return false;
  return [
    "/api/v1/admin/plugins/registry/sync",
    "/api/v1/plugins/registry/sync",
    "/api/v1/plugins/install",
  ].includes(request.routeOptions.url ?? "");
}

function releasePhasedMutationResponse(request: FastifyRequest): void {
  const release = Reflect.get(request, phasedMutationResponseReleaseSymbol) as (() => void) | undefined;
  if (!release) return;
  Reflect.deleteProperty(request, phasedMutationResponseReleaseSymbol);
  release();
}

function requestMayMutateDuringStorageRecovery(request: FastifyRequest): boolean {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") return true;
  return requestUsesPhasedAuthMutation(request) || isWorkerReadDispatch(request);
}

export function registerStorageRecoveryMaintenanceGate(app: FastifyInstance, gate: StorageRecoveryMaintenanceGate): void {
  app.addHook("onRequest", async (request, reply) => {
    if (!gate.isActive || !requestMayMutateDuringStorageRecovery(request)) return;
    return storageRecoveryBusy(reply);
  });
}

/**
 * Provider-backed AI routes own several short durable phases instead of one
 * request-length critical section. Reacquire the coordinator while Fastify
 * finalizes idempotency records, authoritative event sequences, and the
 * response flush.
 */
export function registerPhasedMutationResponseGate(app: FastifyInstance, store: StateStore, coordinator: DurableMutationCoordinator): void {
  app.addHook("onSend", async (request, _reply, payload) => {
    if (!requestUsesPhasedMutation(request) || Reflect.has(request, phasedMutationResponseReleaseSymbol) || Reflect.get(request, durableMutationFinalizedSymbol)) return payload;
    Reflect.set(request, phasedMutationResponseReleaseSymbol, await coordinator.acquire(request));
    Reflect.set(request, durableMutationScopeSymbol, {
      ...(store.restoreDurableState ? {} : { fallbackSnapshot: structuredClone(store.state) }),
      rolledBack: false,
    } satisfies DurableMutationScope);
    return payload;
  });
  app.addHook("onResponse", (request, _reply, done) => {
    releasePhasedMutationResponse(request);
    done();
  });
}

const beyondCopyPath = "/api/v1/campaigns/:campaignId/dnd/beyond-copy";
export const beyondUploadPath = beyondCopyPath + "/file";
const beyondReservations = new WeakMap<FastifyRequest, { owner: string; release(): void }>();

function checkWaitingRequest(request: FastifyRequest, initial: boolean): void {
  if (Reflect.get(request, durableMutationAbortedSymbol) || request.raw.aborted || (initial && (request.raw.socket.destroyed || (request.raw.destroyed && !request.raw.complete)))) {
    const error = new Error("Request aborted while waiting for the durable mutation gate") as Error & { statusCode: number };
    error.statusCode = 499;
    throw error;
  }
}

function beginDurableMutation(request: FastifyRequest, store: StateStore, release: () => void, initial: boolean): void {
  Reflect.set(request, durableMutationReleaseSymbol, release);
  try {
    checkWaitingRequest(request, initial);
    // Production stores reload their last atomic durable commit on rollback.
    // Compatibility snapshots must start *after* any intervening writes.
    Reflect.set(request, durableMutationScopeSymbol, {
      ...(store.restoreDurableState ? {} : { fallbackSnapshot: structuredClone(store.state) }),
      rolledBack: false,
    } satisfies DurableMutationScope);
  } catch (error) {
    releaseDurableMutation(request);
    throw error;
  }
}

const requestWriters = new WeakMap<FastifyRequest, DurableMutationCoordinator>();
const preparingObjects = new WeakMap<FastifyRequest, () => void>();

/**
 * Yield the writer only with no uncommitted changes, e.g. while scanning
 * detached bytes or waiting for an external delivery. The caller must check
 * fresh permissions and revisions before applying the result to live state.
 * Storage checkpoints also need to wait for staged files to commit or abort.
 */
export async function outsideWriter<T>(
  request: FastifyRequest, store: StateStore, prepare: (resume: () => Promise<void>) => Promise<T>, options: { stageObjects?: boolean } = {},
): Promise<T> {
  const coordinator = requestWriters.get(request);
  if (!coordinator || !Reflect.has(request, durableMutationReleaseSymbol)) return prepare(async () => {});
  if (options.stageObjects && !preparingObjects.has(request)) {
    preparingObjects.set(request, coordinator.storage.beginObjectPreparation());
  }
  Reflect.deleteProperty(request, durableMutationScopeSymbol);
  releaseSharedMutation(request);
  // A tool may ask to commit its result before returning. Reacquire once
  // and keep the decision, its resulting records and the receipt atomic.
  let resumed: Promise<void> | undefined;
  const resume = () => resumed ??= coordinator.acquire(request).then((release) => beginDurableMutation(request, store, release, false));
  try {
    return await prepare(resume);
  } finally {
    await resume();
  }
}

/** Capture the session, organization, memberships, effective grants and server role. */
export function mutationAccessCheck(request: FastifyRequest, store: StateStore): () => boolean {
  const identity = idempotencyIdentityFromHeaders(store, request.headers, true);
  return () => Boolean(identity && identity.authorizationHash === idempotencyIdentityFromHeaders(store, request.headers, true)?.authorizationHash);
}

/** Keep the owner's place through response finalization. Only pure upload work can leave the shared gate. */
export async function prepareBeyondUpload<T>(request: FastifyRequest, owner: string, store: StateStore, coordinator: DurableMutationCoordinator, prepare: () => Promise<T>): Promise<T> {
  if (beyondReservations.get(request)?.owner !== owner || !Reflect.has(request, durableMutationReleaseSymbol)) return prepare();
  Reflect.deleteProperty(request, durableMutationScopeSymbol);
  releaseSharedMutation(request);
  try {
    return await prepare();
  } finally {
    beginDurableMutation(request, store, await coordinator.acquire(request), false);
  }
}

/** Drain accepted requests before shutting down persistence and event delivery. */
export function registerDurableMutationFlush(app: FastifyInstance, store: StateStore, coordinator: DurableMutationCoordinator, operationsObservability: OperationsObservability, idempotencyFinalizer: IdempotencyFinalizer): () => Promise<void> {
  // Memory stores share the accepted-state validation/rollback boundary too.
  const flush = store.flush?.bind(store);
  // Fastify can close a disconnected socket before its handler finishes. Even
  // reads and phased requests can flush state onSend. Track their lifetime
  // separately from the gate, which some requests release and reacquire.
  const pending = new Map<FastifyRequest, (() => void) | undefined>();
  const parsing = new WeakSet<FastifyRequest>();
  const drains = new Set<() => void>();
  function finishRequest(request: FastifyRequest) {
    releaseDurableMutation(request);
    releaseArchiveDestinations(request);
    preparingObjects.get(request)?.();
    preparingObjects.delete(request);
    requestWriters.delete(request);
    releasePhasedMutationResponse(request);
    pending.get(request)?.();
    if (!pending.delete(request) || pending.size) return;
    for (const resolve of drains) resolve();
    drains.clear();
  }

  // Receipts are unique per user, method and key, even across login sessions
  // and endpoints. Queue a conflicting key behind the upload too, so a bad
  // upload leaves the key available and a successful one wins the race.
  const { beyondOwners } = coordinator.storage;

  // Phased work skips the writer. Reserve overlaps in either arrival order
  // before acquiring any gate. In particular, a backup must never join the
  // upload owner queue it needs to drain. Keep the usual writer ordering
  // between uploads and other writes queued on the same receipt.
  type ReceiptWaiters = { writers?: Set<Promise<void>>; phases: Set<Promise<void>> };
  const activeReceipts = new Map<string, ReceiptWaiters>();
  // Completed bodies can arrive out of order, e.g. a bodyless deletion
  // overtaking the book it deletes. Order admission for this owner only.
  const bookAdmissions = new Map<string, Promise<void>>();
  const admissions = new WeakMap<FastifyRequest, { previous: Promise<void>[]; admit?: () => void }>();
  function reserveReceipt(request: FastifyRequest, userId: string, receipt: string, copy: boolean, phased: boolean): Promise<void>[] {
    const key = stableJson([userId, receipt]);
    const group: ReceiptWaiters = activeReceipts.get(key) ?? { phases: new Set() };
    if (!copy && !phased && !group.writers) return [];
    // Once an upload joins, preserve order through the last waiter. Otherwise
    // a failed upload releases every queued phase to claim its key at once.
    const own = phased ? group.phases : (group.writers ??= new Set());
    const previous = group.writers ? [...group.phases] : [];
    if (phased && group.writers) previous.push(...group.writers);
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    own.add(done);
    activeReceipts.set(key, group);
    pending.set(request, () => {
      own.delete(done);
      if (!group.writers?.size && !group.phases.size) activeReceipts.delete(key);
      finish();
    });
    return previous;
  }
  app.addHook("onRequest", async (request) => {
    // Trust only Fastify's verified upgrade flag, never an Upgrade header.
    if (request.ws) {
      if (request.method === "GET" && request.routeOptions.url === "/api/v1/realtime") return;
      // The websocket plugin also hijacks upgrades to ordinary routes and
      // closes the socket without running the HTTP handler or response hooks.
      request.raw.socket.once("close", () => {
        Reflect.set(request, durableMutationAbortedSymbol, true);
        finishRequest(request);
      });
    }
    pending.set(request, undefined);
    requestWriters.set(request, coordinator);
    parsing.add(request);
    if (request.ws || (request.method !== "POST" && request.method !== "DELETE")) return;
    if (request.routeOptions.url === "/api/v1/mcp") return;
    const copy = request.routeOptions.url?.startsWith(beyondCopyPath) === true;
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    const phased = (!flush && !copy) || requestUsesPhasedMutation(request);
    if (!copy && (!key || (!phased && !activeReceipts.size))) return;
    const userId = currentUserIdWithoutSessionTouch(store, request.headers)
      ?? idempotencyIdentityFromHeaders(store, request.headers, true)?.userId;
    if (!userId) return;
    const previous = key && idempotencyPathIsEligible(matchedPath(request))
      ? reserveReceipt(request, userId, request.method + ":" + key, copy, phased)
      : [];
    if (!copy) {
      if (previous.length) admissions.set(request, { previous });
      return;
    }
    const earlier = bookAdmissions.get(userId);
    if (earlier) previous.push(earlier);
    let ready!: () => void;
    const admitted = new Promise<void>(resolve => { ready = resolve; });
    const tail = earlier ? earlier.then(() => admitted) : admitted;
    bookAdmissions.set(userId, tail);
    void tail.then(() => {
      if (bookAdmissions.get(userId) === tail) bookAdmissions.delete(userId);
    });
    const finish = pending.get(request);
    pending.set(request, () => { ready(); finish?.(); });
    admissions.set(request, { previous, admit: ready });
  });
  // Body delivery is bounded by the server, and never owns the writer or
  // blocks a storage checkpoint. Only a complete request joins those queues.
  app.addHook("preValidation", async (request) => {
    if (request.ws) return;
    parsing.delete(request);
    const admission = admissions.get(request);
    if (admission?.previous.length) await Promise.all(admission.previous);
    checkWaitingRequest(request, true);
    const copyMethod = request.method === "POST" || request.method === "DELETE";
    const copy = copyMethod && request.routeOptions.url?.startsWith(beyondCopyPath) === true;
    const key = copyMethod && opaqueHeaderText(request.headers["idempotency-key"]);
    const receipt = key && request.method + ":" + key;
    if ((!flush && !copy) || !durableMutationSnapshotRequired(store, request)) return;
    const acquiring = flush && coordinator.storage.acquireRequest(request);
    admission?.admit?.();
    let release = await acquiring;
    if (copy || (receipt && beyondOwners.size)) {
      // Legacy receipt identity can outlive a session during a transport
      // change. Reserve it here too, or replay could wait while holding the
      // shared gate needed by the first request. Route auth is unchanged.
      const owner = currentUserIdWithoutSessionTouch(store, request.headers)
        ?? (receipt && beyondOwners.size ? idempotencyIdentityFromHeaders(store, request.headers, true)?.userId : undefined);
      const previous = owner ? beyondOwners.get(owner) : undefined;
      if (owner && (copy || (receipt && previous?.receipts.has(receipt)))) {
        // Queue before checking replay. A later request
        // must never wait for its predecessor while holding the shared gate.
        let finish!: () => void;
        const done = new Promise<void>((resolve) => { finish = resolve; });
        const receipts = previous?.receipts ?? new Map<string, Promise<void>>();
        if (receipt) receipts.set(receipt, done);
        beyondOwners.set(owner, { tail: done, receipts });
        if (previous) {
          release?.();
          await previous.tail;
          release = flush && await coordinator.acquire(request);
        }
        beyondReservations.set(request, { owner, release() {
          if (beyondOwners.get(owner)?.tail === done) beyondOwners.delete(owner);
          if (receipt && receipts.get(receipt) === done) receipts.delete(receipt);
          finish();
        } });
      }
    }
    if (release) beginDurableMutation(request, store, release, true);
  });
  app.addHook("onSend", async (request, reply, payload) => {
    if (Reflect.get(request, durableMutationFinalizedSymbol)) return payload;
    const assetRestore = Reflect.get(request, archiveImportAssetRestoreSymbol) as ArchiveAssetRestoreTransaction | undefined;
    const events = Reflect.get(request, mutationEventScopeSymbol) as MutationEventScope | undefined;
    try {
      const aborted = Reflect.get(request, durableMutationAbortedSymbol) === true;
      if (aborted || (assetRestore && (reply.statusCode < 200 || reply.statusCode >= 400))) {
        events?.discard();
        if (assetRestore) await rollbackRequestArchiveImport(request, store, assetRestore);
        else rollbackDurableMutation(request, store);
        idempotencyFinalizer.settle(request, false);
        return payload;
      }
      const successfulResponse = reply.statusCode >= 200 && reply.statusCode < 300;
      if (successfulResponse) events?.prepare();
      else events?.discard();
      // The replay record, authoritative sequences, queued webhook ledger, and
      // domain mutation share one validated persistence boundary.
      idempotencyFinalizer.prepareSave(request);
      // Error responses can still persist authentication lockouts and audits;
      // redirects/GET callbacks also own legitimate session state changes.
      if (flush) {
        const flushStartedAt = Date.now();
        try {
          flush();
          operationsObservability.recordPersistence("succeeded", Date.now() - flushStartedAt);
        } catch (error) {
          operationsObservability.recordPersistence("failed", Date.now() - flushStartedAt);
          throw error;
        }
      }
      if (reply.statusCode >= 200 && reply.statusCode < 400) await assetRestore?.commit();
      Reflect.set(request, durableMutationCommittedSymbol, true);
      if (successfulResponse) events?.publish();
      idempotencyFinalizer.settle(request, true);
      return payload;
    } catch (error) {
      events?.discard();
      try {
        if (!assetRestore) rollbackDurableMutation(request, store);
        else {
          try {
            await rollbackRequestArchiveImport(request, store, assetRestore);
          } catch (rollbackError) {
            const original = normalizeArchiveImportError(error);
            const failure = new Error(`Campaign archive response finalization failed and object rollback was incomplete: ${original.message}; ${normalizeArchiveImportError(rollbackError).message}`);
            failure.cause = original;
            throw failure;
          }
        }
      } finally {
        idempotencyFinalizer.settle(request, false);
      }
      throw error;
    } finally {
      // Fastify can run onSend again to serialize an error response. Once this
      // request releases its gate, it must never flush or restore shared state.
      Reflect.set(request, durableMutationFinalizedSymbol, true);
      finishRequest(request);
    }
  });
  app.addHook("onError", async (request) => {
    if (Reflect.get(request, durableMutationFinalizedSymbol)) return;
    const events = Reflect.get(request, mutationEventScopeSymbol) as MutationEventScope | undefined;
    const assetRestore = Reflect.get(request, archiveImportAssetRestoreSymbol) as ArchiveAssetRestoreTransaction | undefined;
    try {
      if (Reflect.get(request, durableMutationCommittedSymbol)) return;
      events?.discard();
      if (!assetRestore) rollbackDurableMutation(request, store);
      else {
        try {
          await rollbackRequestArchiveImport(request, store, assetRestore);
        } catch (error) {
          request.log.error(error, "Campaign archive object rollback failed during request error handling");
        }
      }
    } finally {
      Reflect.set(request, durableMutationFinalizedSymbol, true);
      idempotencyFinalizer.settle(request, Reflect.get(request, durableMutationCommittedSymbol) === true);
      finishRequest(request);
    }
  });
  app.addHook("onResponse", (request, _reply, done) => {
    finishRequest(request);
    done();
  });
  app.addHook("onRequestAbort", async (request) => {
    Reflect.set(request, durableMutationAbortedSymbol, true);
    const abortController = Reflect.get(request, archiveImportAbortControllerSymbol) as AbortController | undefined;
    abortController?.abort(new Error("Campaign archive import request was aborted"));
    // Incomplete uploads have not entered preValidation and may never
    // reach a response hook. They cannot have acquired any reservations.
    if (parsing.has(request) && !request.raw.complete) finishRequest(request);
    // For a complete body, do not roll back or release here: a non-cancellable handler can still be
    // executing after the socket aborts. Its normal onSend/onError completion
    // owns rollback and gate release, preventing later writes from racing a
    // request that is still mutating in-memory state.
  });

  return () => pending.size ? new Promise<void>((resolve) => drains.add(resolve)) : Promise.resolve();
}

function releaseDurableMutation(request: FastifyRequest): void {
  releaseSharedMutation(request);
  beyondReservations.get(request)?.release();
  beyondReservations.delete(request);
}

function releaseSharedMutation(request: FastifyRequest): void {
  const release = Reflect.get(request, durableMutationReleaseSymbol) as (() => void) | undefined;
  if (!release) return;
  Reflect.deleteProperty(request, durableMutationReleaseSymbol);
  release();
}

async function rollbackRequestArchiveImport(request: FastifyRequest, store: StateStore, assetRestore: ArchiveAssetRestoreTransaction): Promise<void> {
  const rollbackFailures: Error[] = [];
  const snapshot = Reflect.get(request, archiveImportStateSnapshotSymbol) as EngineState | undefined;
  // Asset finalization can fail after state flush. The latest durable state is
  // then the imported candidate, so compensate from the archive's own snapshot.
  if (snapshot) {
    try {
      store.replace(snapshot);
      store.flush?.();
    } catch (error) {
      store.state = snapshot;
      rollbackFailures.push(normalizeArchiveImportError(error));
    }
    const scope = Reflect.get(request, durableMutationScopeSymbol) as DurableMutationScope | undefined;
    if (scope) scope.rolledBack = true;
  } else rollbackDurableMutation(request, store);
  try {
    await assetRestore.rollback();
  } catch (error) {
    rollbackFailures.push(normalizeArchiveImportError(error));
  }
  if (rollbackFailures.length > 0) {
    throw new Error(`Campaign archive request rollback was incomplete: ${rollbackFailures.map((failure) => failure.message).join("; ")}`);
  }
}

function durableMutationSnapshotRequired(store: StateStore, request: FastifyRequest): boolean {
  const method = request.method.toUpperCase();
  if (requestUsesPhasedMutation(request)) return false;
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  const now = Date.now();
  const session = findSessionFromCredential(store, sessionCredentialFromRequest(request.url, request.headers));
  if (!session) return false;
  const previousLastSeenAt = Date.parse(session.lastSeenAt);
  return !Number.isFinite(previousLastSeenAt) || now - previousLastSeenAt >= SESSION_LAST_SEEN_PERSIST_INTERVAL_MS;
}

export function persistPhasedMutationState(request: FastifyRequest, store: StateStore): void {
  const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
  const previousDeferSaves = saveScope?.deferSaves;
  if (saveScope) saveScope.deferSaves = false;
  try {
    store.save();
    store.flush?.();
    if (saveScope) saveScope.saveRequested = false;
  } finally {
    if (saveScope && previousDeferSaves !== undefined) saveScope.deferSaves = previousDeferSaves;
  }
}

/** Each short commit needs its own rollback boundary after slow work outside the writer. */
export async function runDurablePhase<T>(
  request: FastifyRequest,
  store: StateStore,
  coordinator: DurableMutationCoordinator,
  operation: () => Promise<T> | T,
): Promise<T> {
  return coordinator.runExclusive(async () => {
    const fallbackSnapshot = store.restoreDurableState ? undefined : structuredClone(store.state);
    try {
      return await operation();
    } catch (error) {
      const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
      if (saveScope) saveScope.saveRequested = false;
      if (store.restoreDurableState) {
        store.restoreDurableState();
      } else if (fallbackSnapshot) {
        store.state = fallbackSnapshot;
        try {
          persistPhasedMutationState(request, store);
        } catch {
          // Preserve the phase failure; the detached in-memory snapshot is safe
          // and remains pending for the next successful durable flush.
        }
      }
      throw error;
    }
  }, request);
}

export const runPhasedAuthMutation = runDurablePhase;

export async function runPhasedAiMutation<T>(
  request: FastifyRequest,
  store: StateStore,
  coordinator: DurableMutationCoordinator,
  operation: () => Promise<T> | T,
): Promise<T> {
  return coordinator.runExclusive(async () => {
    const fallbackSnapshot = store.restoreDurableState ? undefined : structuredClone(store.state);
    const parentEvents = mutationEventScopes.getStore() ?? Reflect.get(request, mutationEventScopeSymbol) as MutationEventScope | undefined;
    const events = parentEvents?.fork();
    const commitPhase = async () => {
      let result: T;
      try {
        result = await operation();
        events?.prepare();
        const accepted = prepareGenerationReceipt(request, store);
        persistPhasedMutationState(request, store);
        accepted?.();
      } catch (error) {
        events?.discard();
        const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
        if (saveScope) saveScope.saveRequested = false;
        if (store.restoreDurableState) {
          store.restoreDurableState();
        } else if (fallbackSnapshot) {
          store.state = fallbackSnapshot;
          try {
            persistPhasedMutationState(request, store);
          } catch {
            // Preserve the phase failure; in-memory state is already rolled back.
          }
        }
        throw error;
      }
      events?.publish();
      return result;
    };
    return events ? mutationEventScopes.run(events, commitPhase) : commitPhase();
  }, request);
}

/**
 * Registry downloads and DNS resolution run outside the global mutation gate.
 * Authorization, registry compare-and-swap checks, package registration, and
 * audit persistence use this short rollback-safe durable phase.
 */
export async function runPhasedPluginRegistryMutation<T>(
  request: FastifyRequest,
  store: StateStore,
  coordinator: DurableMutationCoordinator,
  operation: () => Promise<T> | T,
): Promise<T> {
  return coordinator.runExclusive(async () => {
    const fallbackSnapshot = store.restoreDurableState ? undefined : structuredClone(store.state);
    try {
      const result = await operation();
      persistPhasedMutationState(request, store);
      return result;
    } catch (error) {
      const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
      if (saveScope) saveScope.saveRequested = false;
      if (store.restoreDurableState) {
        store.restoreDurableState();
      } else if (fallbackSnapshot) {
        store.state = fallbackSnapshot;
        try {
          persistPhasedMutationState(request, store);
        } catch {
          // Preserve the phase failure; the in-memory state is already rolled back.
        }
      }
      throw error;
    }
  }, request);
}

function rollbackDurableMutation(request: FastifyRequest, store: StateStore): void {
  if (Reflect.get(request, durableMutationCommittedSymbol)) return;
  const scope = Reflect.get(request, durableMutationScopeSymbol) as DurableMutationScope | undefined;
  if (!scope || scope.rolledBack) return;
  scope.rolledBack = true;
  if (store.restoreDurableState) {
    store.restoreDurableState();
  } else if (scope.fallbackSnapshot) {
    store.state = structuredClone(scope.fallbackSnapshot);
    store.save();
  }
  try {
    // Persist the pre-request snapshot immediately when the failure is transient.
    // If storage is still unavailable, leave that safe snapshot dirty so the next
    // flush retries the rollback rather than the mutation that returned 500.
    if (!store.restoreDurableState) store.flush?.();
  } catch {
    // Preserve the original durability failure reported to the request.
  }
}

export function stageRequestEventsUntilDurableSave(request: FastifyRequest, stageEvents: () => void): void {
  const scope = mutationEventScopes.getStore() ?? Reflect.get(request, mutationEventScopeSymbol) as MutationEventScope | undefined;
  if (!scope?.active) throw new Error("Request event staging requires an active mutation event scope");
  // Callers stage broadcasts only; sequence allocation and external publication
  // remain owned by the durable finalizer.
  mutationEventScopes.run(scope, stageEvents);
}

export function registerIdempotencyReplay(app: FastifyInstance, store: StateStore): IdempotencyFinalizer {
  const saveScopes = new AsyncLocalStorage<IdempotencySaveScope>();
  const inFlight = new Map<string, IdempotencyFlight>();
  const deferredSessionTouches = new WeakSet<FastifyRequest>();
  const persistState = store.save.bind(store);
  const persistReplace = store.replace.bind(store);
  const retainedRecords = store.state.idempotencyRecords.filter((record) => idempotencyRecordIsSafe(record));
  if (retainedRecords.length !== store.state.idempotencyRecords.length) {
    store.state.idempotencyRecords = retainedRecords;
    persistState();
  }
  store.save = () => {
    const saveScope = saveScopes.getStore();
    if (!saveScope?.deferSaves || mutationEventScopes.getStore()?.request !== saveScope.request) {
      persistState();
      return;
    }
    saveScope.saveRequested = true;
  };
  store.replace = (state) => {
    const saveScope = saveScopes.getStore();
    if (!saveScope?.deferSaves || mutationEventScopes.getStore()?.request !== saveScope.request) {
      persistReplace(state);
      return;
    }
    persistReplace(state, { flush: false });
    saveScope.saveRequested = true;
  };

  const flushSaveScope = (request: FastifyRequest, forceSave: boolean): void => {
    const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
    if (!saveScope) {
      if (forceSave) persistState();
      return;
    }
    const shouldSave = forceSave || saveScope.saveRequested;
    saveScope.deferSaves = false;
    saveScope.saveRequested = false;
    if (shouldSave) {
      persistState();
    }
  };

  const flightKey = (context: IdempotencyContext): string => stableJson([context.method, context.userId, context.authorizationHash, context.key]);
  const releaseFlight = (request: FastifyRequest, record?: IdempotencyRecord): void => {
    const flight = Reflect.get(request, idempotencyFlightSymbol) as IdempotencyFlight | undefined;
    if (!flight || flight.settled) return;
    flight.settled = true;
    const key = flightKey(flight.context);
    if (inFlight.get(key) === flight) inFlight.delete(key);
    flight.resolve(record);
  };
  const replayRecord = (request: FastifyRequest, reply: FastifyReply, stored: IdempotencyRecord): boolean => {
    const record = { ...stored, responseBody: receiptBody(stored) };
    // A map may have been edited or deleted since the first response. Its compact
    // import receipt verifies both the scene and its asset before confirming a retry.
    if (request.routeOptions.url === "/api/v1/campaigns/:campaignId/scenes/import-universal-vtt") return false;
    if (stalePluginReceipt(store, request, record)) {
      conflict(reply, "That receipt belongs to a previous plugin installation. Review the current installation before issuing a new request.");
      return true;
    }
    const authorizationHash = idempotencyAuthorizationHash(store, request.headers, record.userId);
    if (!authorizationHash || authorizationHash !== record.authorizationHash) return false;
    if (record.userId && isShopTrade(request.method, request.routeOptions.url) &&
        !canReadTradeReceipt(store, record.userId, request.params, request.body)) return false;
    const replayBody = record.userId ? cardDeckReplayBody(store, request, record.userId, record.responseBody) : record.responseBody;
    if (replayBody === false) return false;
    if (record.userId && !calculationOverrideReplayAllowed(store, request, record.userId)) return false;
    if (record.userId && !detectionReplayAllowed(store, request, record.userId, isTokenVisibleToUser)) return false;
    if (record.userId && !partyRestReplayAllowed(store, request, record.userId)) return false;
    const reviewDenial = record.userId && actorReviewReplayDenial(store, request, record.userId, record.responseBody);
    if (reviewDenial) {
      forbidden(reply, reviewDenial);
      return true;
    }
    if (record.userId && !sceneReplayAllowed(store, request, record.userId)) return false;
    Reflect.set(request, idempotencyReplaySymbol, true);
    if (replayCachedTablePost(store, request, reply, record)) return true;
    const replayHeaders = scimReplayResponseHeaders(record.path, record.responseBody, record.statusCode);
    for (const [name, value] of Object.entries(replayHeaders)) reply.header(name, value);
    // A seat's permissions may be unchanged while a GM has since hidden
    // a token, template or other map feature referenced by the receipt.
    const sceneData = record.contentType?.includes("json") &&
      /"(?:annotations|annotationHistory|coverOverrides|mapPins|playerAccess|activationHistory|walls|foregroundTiles|soundZones|sceneMix|scenePhases|levels)"\s*:/.test(record.responseBody);
    const creatureData = record.contentType?.includes("json") && request.routeOptions.url?.includes("/controlled-creatures");
    const undoData = request.routeOptions.url === "/api/v1/campaigns/:campaignId/dnd/rules-mutations/:mutationId/undo";
    const vitalsData = request.routeOptions.url?.endsWith("/combat-vitals");
    let responseBody: unknown = replayBody;
    // A record can change audience independently of a saved table or seat.
    if (record.userId && (request.routeOptions.url === "/api/v1/campaigns/:campaignId/rollable-tables" ||
        request.routeOptions.url === "/api/v1/campaigns/:campaignId/rollable-tables/:tableId") && record.responseBody.includes('"link":')) {
      responseBody = tableForUser(store, record.userId, JSON.parse(record.responseBody));
    }
    if (record.userId && (sceneData || creatureData || undoData || vitalsData)) {
      const parsed = JSON.parse(record.responseBody);
      responseBody = creatureData && Array.isArray(parsed?.actors) && Array.isArray(parsed?.records)
        ? controlledCreatureMutationPayload(store, record.userId, parsed, combatPayloadForUser)
        : parsed;
      if (undoData && parsed?.undone) responseBody = dndUndoPayloadForUser(store, record.userId, parsed, combatPayloadForUser);
      if (vitalsData && parsed?.combat) responseBody = { ...parsed, combat: combatPayloadForUser(store, record.userId, parsed.combat) };
      if (sceneData) responseBody = projectSceneResponseForUser(store, record.userId, responseBody);
    }
    reply
      .code(record.statusCode)
      .header("Idempotency-Replayed", "true")
      .type(record.contentType ?? "application/json")
      .send(responseBody);
    return true;
  };

  app.addHook("preHandler", async (request, reply) => {
    const studio = isStudioGeneration(request) && !workerAuthorizationRequested(request.headers);
    const lookup = request.headers["x-otte-replay-only"];
    const cancel = request.headers["x-otte-cancel-generation"];
    if (studio && lookup !== undefined && lookup !== "1") return badRequest(reply, "Invalid generation receipt check.");
    if (cancel !== undefined && (!studio || cancel !== "1" || lookup !== undefined)) return badRequest(reply, "Invalid generation cancellation.");
    const checkGeneration = studio && (lookup === "1" || cancel === "1");
    if (lookup !== undefined && isShopTrade(request.method, request.routeOptions.url)) {
      // A connection can drop before the order reaches us. Never run a trade
      // handler on a receipt lookup, even when the key has no saved response.
      const key = opaqueHeaderText(request.headers["idempotency-key"]);
      if (lookup !== "1" || !key || key.length > IDEMPOTENCY_MAX_KEY_LENGTH)
        return badRequest(reply, "Provide the original Idempotency-Key and a receipt check of 1.");
      const identity = idempotencyIdentityFromHeaders(store, request.headers, true);
      if (!identity) return forbidden(reply, "Sign in to check this receipt.");
      const stored = store.state.idempotencyRecords.find((row) => row.key === key && row.method === request.method &&
        row.userId === identity.userId && row.path === request.url);
      if (stored && stored.requestHash === requestBodyHash(request.body ?? null) && replayRecord(request, reply, stored)) return reply;
      return conflict(reply, "No matching shop receipt. Check your roll, purse and inventory before trying again.");
    }
    if (!studio && lookup !== undefined) {
      // A receipt check must authorize against live state, never return a cached
      // deleted record or repopulate the normal replay ledger with a lookup.
      if (request.headers["x-otte-replay-only"] !== "1" || !supportsCreationCheck(request.method, request.routeOptions.url)) {
        return badRequest(reply, "This endpoint does not support creation checks.");
      }
      const key = opaqueHeaderText(request.headers["idempotency-key"]);
      if (!key || key.length > IDEMPOTENCY_MAX_KEY_LENGTH) return badRequest(reply, "Provide the original Idempotency-Key.");
      return;
    }
    // One-shot pictures contain private, expiring capabilities.
    if (!isIdempotentReplayCandidate(request.method) || isLiveCapture(request) || isMcpDispatch(request)) return;
    // Discovery and resource reads must always reflect live authorization.
    if (request.routeOptions.url === "/api/v1/mcp") {
      const body = request.body;
      if (!isRecord(body) || body.method !== "tools/call" || !isRecord(body.params) ||
          typeof body.params.name !== "string" || readOnlyTools.has(body.params.name)) return;
    }
    const routePath = matchedPath(request);
    if (!idempotencyPathIsEligible(routePath)) return;
    // A read-only reward review contains the private GM roster and must always reflect live XP and inventory.
    if (request.routeOptions.url === "/api/v1/combats/:combatId/dnd/settlement" && isRecord(request.body) && request.body.action === "preview") return;
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key) return checkGeneration ? badRequest(reply, "Provide the original Idempotency-Key.") : undefined;
    if (key.length > IDEMPOTENCY_MAX_KEY_LENGTH) {
      return badRequest(reply, `Idempotency-Key must be ${IDEMPOTENCY_MAX_KEY_LENGTH} characters or fewer`);
    }
    // Preparation may let unrelated writes through. Defer session activity
    // until the normal auth checks, or onSend for a replay/conflict.
    const upload = request.method === "POST" && request.routeOptions.url === beyondUploadPath;
    const identity = idempotencyIdentityFromHeaders(store, request.headers, upload);
    if (upload && !workerAuthorizationRequested(request.headers) && !scimIdempotencyIdentityFromHeaders(request.headers)) deferredSessionTouches.add(request);
    // Anonymous mutation responses include bootstrap, login, registration, invite,
    // password-reset, and OIDC credentials. They are deliberately never replayed.
    if (!identity) return checkGeneration ? forbidden(reply, "Sign in to check this generation.") : undefined;
    if (checkGeneration) {
      const { campaignId } = request.params as { campaignId: string };
      if (!canCampaign(store, identity.userId, campaignId, "ai.proposeChanges")) return forbidden(reply, "Missing permission: ai.proposeChanges");
    }
    const body = scimIdempotencyRequestRepresentation(routePath, request.body ?? null, request.headers);
    const context: IdempotencyContext = {
      key, method: request.method.toUpperCase(), path: request.url, userId: identity.userId,
      requestHash: requestBodyHash(body), authorizationHash: identity.authorizationHash,
    };
    const reservationKey = flightKey(context);
    const unconfirmed = () => reply.code(409).send({
      error: "generation_unconfirmed",
      message: "Completion couldn't be confirmed. Check Studio, proposals and the library before starting a new generation."
    });
    while (true) {
      const legacy = reviewedTablePost(store.state, identity.userId, request.routeOptions.url, body);
      if (legacy === false) return forbidden(reply, "The campaign seat changed. Reopen the table and review this action.");
      const existing = store.state.idempotencyRecords.find((record) => record.key === context.key && record.method === context.method && record.userId === context.userId);
      if (existing) {
        if (existing.path !== context.path || (!matchesStoredBody(existing.requestHash, context.requestHash, body)
          && (!legacy || existing.requestHash !== requestBodyHash(legacy)))) return conflict(reply, "Idempotency-Key was already used for a different request");
        if (studio && existing.authorizationHash !== context.authorizationHash) return forbidden(reply, "This generation belongs to another session or permission set.");
        if (studio && existing.statusCode === 202) {
          const generation = inFlight.get(reservationKey)?.generation;
          if (!generation) return unconfirmed();
          if (cancel) generation.controller.abort();
          return runningGeneration(reply);
        }
        if (replayRecord(request, reply, existing)) return reply;
        if (studio) return unconfirmed();
        if (legacy) return conflict(reply, "This action has a receipt from an earlier session. Check the chat log before sending again.");
      }
      const activeFlight = inFlight.get(reservationKey);
      if (activeFlight) {
        if (activeFlight.context.path !== context.path || activeFlight.context.requestHash !== context.requestHash) {
          return conflict(reply, "Idempotency-Key is already in use for a different request");
        }
        if (checkGeneration) {
          if (cancel) activeFlight.generation?.controller.abort();
          return runningGeneration(reply);
        }
        // The original may be preparing a file or awaiting a delivery. Never
        // wait for its final commit while holding the writer it needs.
        const completed = await outsideWriter(request, store, () => activeFlight.completion);
        if (idempotencyIdentityFromHeaders(store, request.headers, true)?.authorizationHash !== context.authorizationHash) {
          return forbidden(reply, "Your session or permissions changed. Review the action before retrying.");
        }
        if (legacy) continue;
        if (completed && replayRecord(request, reply, completed)) return reply;
        continue;
      }
      // A status check must never fall through to the provider, even after
      // receipt eviction, host restart, or a failed final persistence flush.
      if (checkGeneration) return unconfirmed();
      let resolveFlight!: (record: IdempotencyRecord | undefined) => void;
      const flight: IdempotencyFlight = {
        context, generation: studioOperation(request),
        completion: new Promise((resolve) => {
          resolveFlight = resolve;
        }),
        resolve: (record) => resolveFlight(record),
        settled: false,
      };
      inFlight.set(reservationKey, flight);
      Reflect.set(request, idempotencyFlightSymbol, flight);
      break;
    }
    const saveScope: IdempotencySaveScope = { request, deferSaves: true, saveRequested: false };
    Reflect.set(request, idempotencySaveScopeSymbol, saveScope);
    saveScopes.enterWith(saveScope);
    Reflect.set(request, idempotencyContextSymbol, context);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    if (deferredSessionTouches.delete(request) && !Reflect.get(request, durableMutationFinalizedSymbol)) sessionFromRequest(store, undefined, request.headers);
    if (Reflect.get(request, idempotencyReplaySymbol)) return payload;
    const context = Reflect.get(request, idempotencyContextSymbol) as IdempotencyContext | undefined;
    // A detached caller needs the terminal error as well as a success. Only
    // provider work with a committed pending receipt gets this exception.
    if (!context || reply.statusCode < 200 || (reply.statusCode >= 300 && !studioOperation(request)?.started)) return payload;
    let responseBody = typeof payload === "string" ? payload : Buffer.isBuffer(payload) ? payload.toString("utf8") : JSON.stringify(payload ?? null);
    if (Buffer.byteLength(responseBody, "utf8") > IDEMPOTENCY_MAX_RESPONSE_BYTES || idempotencyResponseContainsSecret(responseBody)) {
      if (!isStudioGeneration(request) || workerAuthorizationRequested(request.headers)) return payload;
      responseBody = studioCompletionReceipt(responseBody, reply.statusCode, idempotencyValueContainsSecret);
      if (Buffer.byteLength(responseBody, "utf8") > IDEMPOTENCY_MAX_RESPONSE_BYTES || idempotencyResponseContainsSecret(responseBody)) return payload;
    }
    const authorizationHash = idempotencyAuthorizationHash(store, request.headers, context.userId);
    if (!authorizationHash) return payload;
    const now = nowIso();
    const record: IdempotencyRecord = { ...context, authorizationHash, statusCode: reply.statusCode, contentType: reply.getHeader("content-type")?.toString(), ...packReceiptBody(responseBody), createdAt: now, updatedAt: now };
    const review = privateActorReviews.get(request);
    if (review) record.actorReview = review;
    const pluginRevision = pluginReceiptRevision(store, request);
    if (pluginRevision) record.pluginInstallationRevision = pluginRevision;
    rememberIdempotencyRecord(store.state, record);
    Reflect.set(request, idempotencyPreparedRecordSymbol, record);
    const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
    if (saveScope) saveScope.saveRequested = true;
    else store.save();
    return payload;
  });

  app.addHook("onClose", async () => {
    for (const flight of inFlight.values()) {
      if (flight.settled) continue;
      flight.settled = true;
      flight.resolve(undefined);
    }
    inFlight.clear();
  });
  return {
    prepareSave: (request) => flushSaveScope(request, false),
    settle: (request, committed) => {
      const record = Reflect.get(request, idempotencyPreparedRecordSymbol) as IdempotencyRecord | undefined;
      Reflect.deleteProperty(request, idempotencyPreparedRecordSymbol);
      if (!committed && record) store.state.idempotencyRecords = store.state.idempotencyRecords.filter((candidate) => candidate !== record);
      const saveScope = Reflect.get(request, idempotencySaveScopeSymbol) as IdempotencySaveScope | undefined;
      if (saveScope) {
        saveScope.deferSaves = false;
        saveScope.saveRequested = false;
      }
      releaseFlight(request, committed ? record : undefined);
    },
  };
}

function idempotencyRecordIsSafe(record: EngineState["idempotencyRecords"][number]): boolean {
  return Boolean(record.userId && record.authorizationHash) && idempotencyPathIsEligible(record.path) && !idempotencyResponseContainsSecret(receiptBody(record));
}

function idempotencyPathIsEligible(path: string): boolean {
  const pathname = path.split("?")[0] ?? path;
  // A read acknowledgement is a per-user set insertion. Always check the
  // current audience and return today's handout instead of a prior receipt.
  if (/^\/api\/v1\/handouts\/[^/]+\/read$/.test(pathname)) return false;
  // Defense decisions use a digest on the action and always recheck seat and projection.
  if (/^\/api\/v1\/combats\/[^/]+\/actions\/[^/]+\/defense$/.test(pathname)) return false;
  if (pathname.endsWith("/characters/import/preview")) return false;
  if (pathname.endsWith("/library-copy/preview")) return false;
  if (pathname === "/api/v1/auth" || pathname.startsWith("/api/v1/auth/")) return false;
  // A party request owns a campaign- and creator-scoped key for its full lifetime.
  if (/^\/api\/v1\/campaigns\/[^/]+\/party-roll-requests$/.test(pathname)) return false;
  // GM rules, safety signals and votes retain digests and re-project the current state on retry.
  if (/^\/api\/v1\/campaigns\/[^/]+\/table-rules$/.test(pathname)) return false;
  if (/^\/api\/v1\/campaigns\/[^/]+\/table-tools$/.test(pathname)) return false;
  if (pathname === "/api/v1/invites/accept") return false;
  if (pathname === "/api/v1/organization/invites") return false;
  if (/^\/api\/v1\/campaigns\/[^/]+\/invites$/.test(pathname)) return false;
  if (/^\/api\/v1\/assets\/[^/]+\/delivery-url$/.test(pathname)) return false;
  if (/^\/api\/v1\/campaigns\/[^/]+\/assets\/delivery-urls$/.test(pathname)) return false;
  if (/^\/api\/v1\/admin\/users\/[^/]+\/password-reset$/.test(pathname)) return false;
  if (/^\/api\/v1\/campaigns\/[^/]+\/webhooks$/.test(pathname)) return false;
  if (/^\/api\/v1\/campaigns\/[^/]+\/webhooks\/[^/]+\/rotate-secret$/.test(pathname)) return false;
  if (pathname === "/api/v1/admin/email-outbox/retry-all" || /^\/api\/v1\/admin\/email-outbox\/[^/]+\/retry$/.test(pathname)) return false;
  return true;
}

const idempotencySecretResponseKeys = new Set(["accesstoken", "apikey", "accepturl", "authorizationcode", "authorizationurl", "bearertoken", "clientsecret", "credential", "credentials", "enrollmentsecret", "enrollmenturl", "mfasecret", "otpauthurl", "password", "passwordresettoken", "passwordreseturl", "privatekey", "recoverycode", "recoverycodes", "recoveryurl", "refreshtoken", "resettoken", "reseturl", "secret", "sessiontoken", "signature", "signingsecret", "signedurl", "token", "totpsecret"]);

function idempotencyResponseContainsSecret(responseBody: string): boolean {
  let value: unknown;
  try {
    value = JSON.parse(responseBody) as unknown;
  } catch {
    return false;
  }
  return idempotencyValueContainsSecret(value);
}

function idempotencyValueContainsSecret(value: unknown, path: string[] = []): boolean {
  if (typeof value === "string") {
    return /(?:^|[^A-Za-z0-9])(?:ots|oti|opr|oss|otte_whsec)_[A-Za-z0-9_-]+|otr-[a-f0-9]{8}-[a-f0-9]{8}|otpauth:\/\/|[?&](?:access_?token|refresh_?token|session_?token|token|signature|invite|code)=/i.test(value);
  }
  if (Array.isArray(value)) return value.some((nested, index) => idempotencyValueContainsSecret(nested, [...path, String(index)]));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([key, nested]) => {
    const normalizedKey = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const nonSecretDomainToken = normalizedKey === "token" && controlledCreatureTokenTemplatePath([...path, key], nested);
    return (idempotencySecretResponseKeys.has(normalizedKey) && !nonSecretDomainToken) || idempotencyValueContainsSecret(nested, [...path, key]);
  });
}

function controlledCreatureTokenTemplatePath(path: string[], value: unknown): boolean {
  const joined = path.join(".");
  if (joined !== "controlledCreatureHandoff.prefill.token" && joined !== "preparation.request.controlledCreature.token") return false;
  if (!isRecord(value)) return false;
  const allowed = new Set(["name", "x", "y", "width", "height", "rotation", "hidden", "disposition", "imageAssetId"]);
  return Object.keys(value).every((key) => allowed.has(key))
    && ["x", "y", "width", "height"].every((key) => value[key] === undefined || typeof value[key] === "number")
    && (value.disposition === undefined || value.disposition === "friendly" || value.disposition === "neutral" || value.disposition === "hostile");
}

function isIdempotentReplayCandidate(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

function idempotencyIdentityFromHeaders(store: StateStore, headers: Record<string, string | string[] | undefined>, readOnly = false): IdempotencyIdentity | undefined {
  if (workerAuthorizationRequested(headers)) {
    const worker = workerIdempotencyAuthorizationHash(headers);
    return worker ? { userId: `worker:${worker.workerId}`, authorizationHash: worker.authorizationHash } : undefined;
  }
  const scim = scimIdempotencyIdentityFromHeaders(headers);
  if (scim) return scim;
  const session = readOnly ? findSessionFromCredential(store, sessionCredentialFromRequest(undefined, headers)) : sessionFromRequest(store, undefined, headers);
  if (session && isActiveUserId(store, session.userId)) {
    return { userId: session.userId, authorizationHash: idempotencyAuthorizationHashForUser(store, session.userId, session.id, session.activeOrganizationId) };
  }
  if (!legacyUserHeaderEnabled()) return undefined;
  const header = headers["x-user-id"];
  const userId = Array.isArray(header) ? header[0] : header;
  if (!userId || !isActiveUserId(store, userId)) return undefined;
  return { userId, authorizationHash: idempotencyAuthorizationHashForUser(store, userId, "legacy-user-header") };
}

function idempotencyAuthorizationHash(store: StateStore, headers: Record<string, string | string[] | undefined>, expectedUserId?: string): string | undefined {
  const identity = idempotencyIdentityFromHeaders(store, headers);
  if (!identity || (expectedUserId && identity.userId !== expectedUserId)) return undefined;
  return identity.authorizationHash;
}

function idempotencyAuthorizationHashForUser(store: StateStore, userId: string, sessionId: string, requestedOrganizationId?: string): string {
  const user = store.state.users.find((candidate) => candidate.id === userId);
  const organizationMemberships = store.state.organizationMembers
    .filter((member) => member.userId === userId)
    .map((member) => ({ organizationId: member.organizationId, role: member.role }))
    .sort((left, right) => left.organizationId.localeCompare(right.organizationId) || left.role.localeCompare(right.role));
  const campaignMemberships = store.state.members
    .filter((member) => member.userId === userId)
    .map((member) => ({ campaignId: member.campaignId, role: member.role }))
    .sort((left, right) => left.campaignId.localeCompare(right.campaignId) || left.role.localeCompare(right.role));
  const rolesByCampaign = new Map(campaignMemberships.map((member) => [member.campaignId, member.role]));
  const effectiveGrants = store.state.permissionGrants
    .filter((grant) => {
      if (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()) return false;
      if (grant.subjectType === "user") return grant.subjectId === userId;
      return grant.subjectType === "role" && rolesByCampaign.get(grant.campaignId) === grant.subjectId;
    })
    .map((grant) => ({ campaignId: grant.campaignId, subjectType: grant.subjectType, subjectId: grant.subjectId, permissions: [...grant.permissions].sort(), expiresAt: grant.expiresAt }))
    .sort((left, right) => stableJson(left).localeCompare(stableJson(right)));
  const accessibleOrganizationIds = new Set([...store.state.organizations.filter((organization) => organization.ownerUserId === userId).map((organization) => organization.id), ...organizationMemberships.map((membership) => membership.organizationId)]);
  const accessibleOrganizations = store.state.organizations
    .filter((organization) => accessibleOrganizationIds.has(organization.id))
    .map((organization) => ({ id: organization.id, ownerUserId: organization.ownerUserId }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const campaigns = campaignMemberships
    .map((membership) => store.state.campaigns.find((campaign) => campaign.id === membership.campaignId))
    .filter((campaign): campaign is Campaign => Boolean(campaign))
    .map((campaign) => ({ id: campaign.id, organizationId: campaign.organizationId }))
    .sort((left, right) => left.id.localeCompare(right.id));
  return hashStableJson({ sessionId, requestedOrganizationId, activeOrganizationId: activeOrganizationIdForUser(store, userId, requestedOrganizationId), user: user ? { id: user.id, disabledAt: user.disabledAt, passwordResetRequired: user.passwordResetRequired, serverAdmin: isServerAdminUser(store, userId) } : undefined, accessibleOrganizations, organizationMemberships, campaigns, campaignMemberships, effectiveGrants });
}
