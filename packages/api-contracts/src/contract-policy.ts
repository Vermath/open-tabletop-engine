/** Versions, headers and policy limits every client shares. */


export const apiVersion = "v1";

export const apiVersionHeader = "OpenTabletop-API-Version";

export const assetDeliveryBatchSize = 64;

export const campaignArchiveStreamContentType = "application/vnd.open-tabletop.ottx-stream";

/** Stable generic-roll identifiers for the reviewed D&D Rage lifecycle. */
export const dnd5eSrdRageActionRollIds = {
  start: "feature-rage",
  extend: "feature-rage-extend",
  end: "feature-rage-end",
} as const;

export type Dnd5eSrdRageActionKind = keyof typeof dnd5eSrdRageActionRollIds;

export const apiContractPolicy = {
  versioning: {
    current: apiVersion,
    basePath: "/api/v1",
    compatibility:
      "v1 routes are additive within the major version; incompatible response or request semantics require a new /api/v{n} base path.",
    deprecation:
      "Deprecated v1 fields and routes must remain documented until the next major API base path is available.",
  },
  auth: {
    scheme: "BearerAuth",
    browserScheme: "SessionCookie",
    header: "Authorization",
    bearerFormat: "opaque ots_ session token",
    productionCookieName: "__Host-otte_session",
    localCookieName: "otte_session",
    browserCompatibility:
      "First-party browsers use an HttpOnly SameSite session cookie. Persisted browser bearer sessions migrate through a short-lived pending child, then confirmation revokes the legacy parent and all pending siblings.",
    queryTokenExceptions: [
      "asset blob delivery",
      "realtime websocket connection",
    ],
  },
  errors: {
    schema: "ErrorResponse",
    fields: ["error", "message", "code", "details", "requestId"],
    semantics: {
      400: "invalid request shape or unsupported parameter",
      401: "missing, expired, or insufficiently completed authentication",
      403: "authenticated caller lacks the explicit permission for the route",
      404: "target resource is absent or not visible to the caller",
      409: "state conflict, duplicate, stale, or not-ready transition",
      422: "well-formed request failed domain validation",
      429: "rate limit exceeded when deployment throttles are enabled",
      500: "unexpected server failure",
    },
  },
  idempotency: {
    header: "Idempotency-Key",
    appliesTo: ["POST", "PUT", "PATCH", "DELETE"],
    excludes: [
      "authentication and credential lifecycle",
      "invite issuance and acceptance",
      "signed asset delivery",
      "secret-bearing responses",
      "anonymous callers",
    ],
    guarantee:
      "Authenticated clients may send a stable key for eligible non-secret mutations. The v1 runtime persists successful JSON responses only when they contain no credentials or capability URLs, and replays matching method/path/user/body requests with Idempotency-Replayed: true; reusing a key for a different request returns 409.",
  },
  pagination: {
    cursorParameter: "cursor",
    limitParameter: "limit",
    offsetParameter: "offset",
    defaultLimit: 50,
    maxLimit: 200,
  },
  rateLimits: {
    statusCode: 429,
    headers: [
      "Retry-After",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
    ],
    enforcement:
      "The API runtime enforces a fixed-window per-route caller limit when OTTE_RATE_LIMIT_ENABLED=true and enables it by default in production. OTTE_RATE_LIMIT_WINDOW_SECONDS and OTTE_RATE_LIMIT_MAX_REQUESTS tune the window and ceiling.",
  },
  realtime: {
    authoritativeSequence:
      "Persisted campaign and stable AI/agent state events consume one monotonic per-campaign sequence. Clients refetch the permission-filtered campaign snapshot when a sequence gap is detected.",
    transientUnsequencedEventTypes: [
      "ai.message.delta",
      "ai.reasoning.delta",
      "ai.reasoning.completed",
      "ai.activity.reported",
      "agent.boardCaptureRequested",
    ],
    transientUnsequencedEvents: [
      "presence envelopes",
      "AI message and reasoning stream progress",
      "AI activity progress",
      "short-lived board capture requests",
    ],
  },
  chat: {
    messageBodyMaxLength: 4096,
  },
} as const;
