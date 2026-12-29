export type * from "./plugin-lifecycle.js";
export type * from "./encounter-rewards.js";
export type * from "./area-spells.js";
export type * from "./combat-zones.js";
export type * from "./opportunity-attacks.js";
export { validSceneMix, type SceneMixLayer, type ScenePhase } from "./audio-cue.js";
export {
  zoneSounds, mapLayerLimit, soundZoneLimit, type ZoneSound, type AmbientLayer, type SceneSoundZone, type MapAmbience,
} from "./audio-cue.js";
export {
  tableSounds, tableSoundUrl, tableSoundFromUrl, type TableSound, type AudioCueLayer, type AudioCueScene, type AudioCueCommand,
  type AudioCueResult,
} from "./audio-cue.js";
export type * from "./character-portability.js";
export type * from "./character-management.js";
export type * from "./push-notifications.js";
export type * from "./dice-fairness.js";
export type * from "./detection.js";
export type * from "./party-rest.js";
export { validRunSteps, runStepLimits } from "./session-steps.js";
export type * from "./dnd-homebrew.js";
export type * from "./dnd-mechanics.js";
export type * from "./character-plans.js";
export type * from "./rulebooks.js";
export type * from "./book-readings.js";
export type * from "./beyond-copy.js";
export type * from "./character-scores.js";
export type * from "./character-progression.js";
import { terrainSurfaces } from "./domain-types.js";
import { apiContractPolicy } from "./contract-policy.js";
import { routes } from "./routes.js";
import { endpointSpecs, type HttpMethod } from "./endpoints.js";
import {
  dateTimeSchema, errorResponse, idempotencyKeyParameter, type OpenApiOperation, type OpenApiParameter, type OpenApiPathItem,
  paginationParameters, scimCompatibleErrorResponse,
} from "./openapi-helpers.js";
import { componentSchemas } from "./schemas.js";
import { routeOperationOverrides } from "./operations.js";
export { terrainSurfaces };
export { pageClipLimits, type PageClipInput, type PageClipResult } from "./page-clip.js";
export { libraryCopyLimits, libraryCopyKinds } from "./library-copy.js";
export type * from "./library-copy.js";
export { campaignWebhookEventTypeValues } from "./openapi-helpers.js";
export { routes } from "./routes.js";
export {
  apiContractPolicy, apiVersion, apiVersionHeader, assetDeliveryBatchSize, campaignArchiveStreamContentType, type Dnd5eSrdRageActionKind,
  dnd5eSrdRageActionRollIds,
} from "./contract-policy.js";
export { rollableTableLimits, tableResultKey, validResultLink, type RollableTableDraw, type LinkedTable } from "./rollable-table-draw.js";
export { cardBacks, cardSymbols, cardDeckLimits } from "./card-deck-schemas.js";

function isMutatingMethod(method: HttpMethod): boolean {
  return method !== "GET";
}

const publicOperations = new Set([
  `GET ${routes.health}`,
  `GET ${routes.mcp}`,
  `GET ${routes.mcpResourceMetadata}`,
  `GET ${routes.mcpAuthorizationMetadata}`,
  `POST ${routes.mcpRegister}`,
  `POST ${routes.mcpToken}`,
  `GET ${routes.openApi}`,
  "GET /api/v1/agent/board-captures/{captureHandle}",
  `GET ${routes.bootstrap}`,
  `POST ${routes.bootstrap}`,
  `POST ${routes.register}`,
  `POST ${routes.login}`,
  `POST ${routes.passwordResetRequest}`,
  `POST ${routes.passwordResetConfirm}`,
  `GET ${routes.invitePreview}`,
  `GET ${routes.oidcConfig}`,
  `GET ${routes.oidcStart}`,
  `POST ${routes.oidcStart}`,
  `GET ${routes.oidcCallback}`,
]);

function operationSecurity(
  method: HttpMethod,
  path: string,
): Array<Record<string, string[]>> | undefined {
  if (publicOperations.has(`${method} ${path}`)) return [];
  if (method === "POST" && path === routes.acceptInvite)
    return [{}, { BearerAuth: [] }, { SessionCookie: [] }];
  if (method === "POST" && path === routes.mcp)
    return [{}, { BearerAuth: [] }, { SessionCookie: [] }];
  return undefined;
}

const paginatedListOperations = new Set([
  `GET ${routes.chat}`,
  "GET /api/v1/campaigns/{campaignId}/rolls",
  "GET /api/v1/combats/{combatId}/audit",
]);

function isListRoute(method: HttpMethod, path: string): boolean {
  return paginatedListOperations.has(`${method} ${path}`);
}

function operationId(method: HttpMethod, path: string): string {
  const suffix = path
    .replace(/^\/api\/v1\//, "")
    .replace(/[{}]/g, "")
    .split(/[/-]/)
    .filter(Boolean)
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join("");
  return `${method.toLowerCase()}${suffix}`;
}

function pathParameters(path: string): OpenApiParameter[] {
  return Array.from(path.matchAll(/\{([^}]+)\}/g), (match) => match[1])
    .filter((name): name is string => Boolean(name))
    .map((name) => ({
      name,
      in: "path",
      required: true,
      schema: {
        type: "string",
      },
    }));
}

function openApiParameterKey(parameter: OpenApiParameter): string {
  const name = parameter.in === "header" ? parameter.name.toLowerCase() : parameter.name;
  return `${parameter.in}:${name}`;
}

const sharedRevisionRoutePatterns: ReadonlyArray<{ methods: ReadonlySet<HttpMethod>; pattern: RegExp }> = [
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/card-decks\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/rollable-tables\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/(?:worlds|scenes|scene-duplications|actors|items|handouts|encounters|combats(?:\/start)?)$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/[^/]+\/(?:tokens|encounter-monster-placements|compendium-monster-placements(?:\/[^/]+\/history)?)$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/(?:archive|restore)$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/archive-import-operations\/[^/]+\/rollback$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/worlds\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/scenes\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/scenes\/[^/]+\/(?:undo|fog\/undo|fog\/apply-preset)$/ },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/scenes\/[^/]+\/(?:annotations|fog|walls|lights|difficult-terrain|cover-overrides|delegations)(?:\/[^/]+)?$/ },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/tokens\/[^/]+(?:\/target)?$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/actors\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/items\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/handouts\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/encounters\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/combats\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/[^/]+\/initiative\/roll-npcs$/ },
  { methods: new Set(["PATCH"]), pattern: /^\/api\/v1\/combats\/[^/]+\/combatants\/[^/]+$/ },
  { methods: new Set(["POST", "PATCH", "DELETE"]), pattern: /^\/api\/v1\/combats\/[^/]+\/environment-mechanics(?:\/[^/]+(?:\/trigger)?)?$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/[^/]+\/effects\/advance$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/combats\/[^/]+\/actions\/[^/]+\/reject$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/members\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/invites\/[^/]+\/revoke$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/[^/]+\/(?:disable|test)$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/webhooks\/[^/]+\/deliveries\/[^/]+\/retry$/ },
  { methods: new Set(["POST", "DELETE"]), pattern: /^\/api\/v1\/content-imports\/[^/]+(?:\/(?:apply|rollback))?$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/plugins\/[^/]+\/install$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/systems\/[^/]+\/install$/ },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/systems\/[^/]+\/actors\/[^/]+\/conditions\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/systems\/[^/]+\/actors\/[^/]+\/attunement$/ },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/v1\/campaigns\/[^/]+\/fog-presets\/[^/]+$/ },
  { methods: new Set(["PATCH"]), pattern: /^\/api\/v1\/assets\/[^/]+(?:\/lifecycle)?$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/dice-macros\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/audio\/[^/]+$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/v1\/chat\/messages\/[^/]+(?:\/moderation)?$/ },
];

function sharedRevisionRoute(method: HttpMethod, path: string): boolean {
  return sharedRevisionRoutePatterns.some((entry) => entry.methods.has(method) && entry.pattern.test(path));
}

function revisionedOperation(method: HttpMethod, path: string, operation: OpenApiOperation): OpenApiOperation {
  if (!sharedRevisionRoute(method, path)) return operation;
  if (method === "DELETE") {
    const expectedRevision: OpenApiParameter = {
      name: "expectedUpdatedAt",
      in: "query",
      required: true,
      schema: dateTimeSchema,
    };
    const parameters = operation.parameters ?? [];
    const { requestBody: _legacyDeleteBody, ...deleteOperation } = operation;
    return {
      ...deleteOperation,
      parameters: parameters.some((parameter) => openApiParameterKey(parameter) === openApiParameterKey(expectedRevision))
        ? parameters.map((parameter) => openApiParameterKey(parameter) === openApiParameterKey(expectedRevision) ? expectedRevision : parameter)
        : [...parameters, expectedRevision],
    };
  }

  const jsonBody = operation.requestBody?.content?.["application/json"] as { schema?: Record<string, unknown> } | undefined;
  const schema = jsonBody?.schema;
  const revisionedSchema = requireRevisionProperty(schema ?? {
    type: "object",
    additionalProperties: false,
    properties: {},
  });
  return {
    ...operation,
    requestBody: {
      ...(operation.requestBody ?? { required: true }),
      required: true,
      content: {
        ...(operation.requestBody?.content ?? {}),
        "application/json": { ...(jsonBody ?? {}), schema: revisionedSchema },
      },
    },
  };
}

function requireRevisionProperty(schema: Record<string, unknown>, seen = new Set<string>()): Record<string, unknown> {
  const ref = typeof schema.$ref === "string" ? schema.$ref : undefined;
  if (ref?.startsWith("#/components/schemas/")) {
    const name = ref.slice("#/components/schemas/".length);
    if (seen.has(name)) throw new Error(`Recursive request schema cannot be revision-augmented: ${name}`);
    const component = (componentSchemas as Record<string, Record<string, unknown>>)[name];
    if (!component) throw new Error(`Missing request schema component: ${name}`);
    return requireRevisionProperty(component, new Set([...seen, name]));
  }
  const branches = ["allOf", "oneOf", "anyOf"] as const;
  for (const branch of branches) {
    if (Array.isArray(schema[branch])) {
      return {
        ...schema,
        [branch]: (schema[branch] as Record<string, unknown>[]).map((candidate) => requireRevisionProperty(candidate, new Set(seen))),
      };
    }
  }
  const required = Array.isArray(schema.required) ? schema.required.filter((value): value is string => typeof value === "string") : [];
  const properties = schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)
    ? schema.properties as Record<string, unknown>
    : {};
  return {
    ...schema,
    type: schema.type ?? "object",
    required: Array.from(new Set([...required, "expectedUpdatedAt"])),
    properties: { ...properties, expectedUpdatedAt: dateTimeSchema },
  };
}

function buildOperation(method: HttpMethod, path: string): OpenApiOperation {
  const parameters = [...pathParameters(path)];
  if (isListRoute(method, path)) parameters.push(...paginationParameters);
  if (isMutatingMethod(method) && idempotencyPathIsEligible(path))
    parameters.push(idempotencyKeyParameter);
  const override = routeOperationOverrides[`${method} ${path}`] ?? {};
  const overrideParameterKeys = new Set(
    (override.parameters ?? []).map(openApiParameterKey),
  );
  const mergedParameters = override.parameters
    ? [
        ...parameters.filter(
          (parameter) => !overrideParameterKeys.has(openApiParameterKey(parameter)),
        ),
        ...override.parameters,
      ]
    : parameters;
  const overrideResponseStatuses = Object.keys(override.responses ?? {});
  const includeDefaultOkResponse =
    overrideResponseStatuses.length === 0 ||
    overrideResponseStatuses.includes("200");
  const security = operationSecurity(method, path);
  const sharedErrorResponse = path.startsWith("/api/v1/scim/v2/")
    ? scimCompatibleErrorResponse
    : errorResponse;

  const operation: OpenApiOperation = {
    operationId: operationId(method, path),
    summary: `${method} ${path}`,
    description: `${method} ${path}. See top-level x-otte-* policy extensions for auth, error, pagination, idempotency, rate-limit, and compatibility semantics shared by v1 routes.`,
    ...(security ? { security } : {}),
    ...(mergedParameters.length > 0 ? { parameters: mergedParameters } : {}),
    responses: {
      ...(includeDefaultOkResponse ? { "200": { description: "OK" } } : {}),
      "400": sharedErrorResponse("Bad request"),
      "401": sharedErrorResponse("Unauthenticated"),
      "403": sharedErrorResponse("Forbidden"),
      "404": sharedErrorResponse("Not found"),
      "409": sharedErrorResponse("Conflict"),
      "422": sharedErrorResponse("Domain validation failed"),
      "429": {
        ...sharedErrorResponse("Rate limit exceeded"),
        headers: {
          "Retry-After": {
            schema: {
              type: "string",
            },
          },
          "X-RateLimit-Limit": {
            schema: {
              type: "integer",
            },
          },
          "X-RateLimit-Remaining": {
            schema: {
              type: "integer",
            },
          },
          "X-RateLimit-Reset": {
            schema: {
              type: "string",
            },
          },
        },
      },
      "500": sharedErrorResponse("Unexpected server error"),
    },
  };

  const resolved = revisionedOperation(method, path, {
    ...operation,
    ...override,
    operationId: override.operationId ?? operation.operationId,
    summary: override.summary ?? operation.summary,
    description: override.description ?? operation.description,
    ...(mergedParameters.length > 0 ? { parameters: mergedParameters } : {}),
    responses: {
      ...operation.responses,
      ...(override.responses ?? {}),
    },
  });
  if (path.startsWith("/api/v1/scim/v2/")) {
    // Resource and error schemas are identical for both supported media types.
    for (const entry of [resolved.requestBody, ...Object.values(resolved.responses)]) {
      const json = entry?.content?.["application/json"];
      if (entry && json) entry.content = { ...entry.content, "application/scim+json": json };
    }
  }
  return resolved;
}

function idempotencyPathIsEligible(path: string): boolean {
  if (path === "/api/v1/campaigns/{campaignId}/systems/{systemId}/characters/import/preview") return false;
  if (path === "/api/v1/auth" || path.startsWith("/api/v1/auth/")) return false;
  if (
    path === "/api/v1/invites/accept" ||
    path === "/api/v1/organization/invites"
  )
    return false;
  if (
    path === "/api/v1/campaigns/{campaignId}/invites" ||
    path === "/api/v1/assets/{assetId}/delivery-url" ||
    path === "/api/v1/campaigns/{campaignId}/assets/delivery-urls" ||
    path === "/api/v1/campaigns/{campaignId}/webhooks" ||
    path === "/api/v1/campaigns/{campaignId}/webhooks/{webhookId}/rotate-secret"
  )
    return false;
  if (path === "/api/v1/admin/users/{userId}/password-reset") return false;
  if (
    path === "/api/v1/campaigns/{campaignId}/dnd/custom-content/preview" ||
    path === "/api/v1/campaigns/{campaignId}/dnd/custom-content/characters/preview" ||
    path === "/api/v1/campaigns/{campaignId}/dnd/monster-templates/preview" ||
    path === "/api/v1/campaigns/{campaignId}/dnd/monster-variants/preview"
  ) return false;
  if (
    path === "/api/v1/admin/email-outbox/retry-all" ||
    path === "/api/v1/admin/email-outbox/{messageId}/retry"
  )
    return false;
  return true;
}

const paths = endpointSpecs.reduce<Record<string, OpenApiPathItem>>(
  (items, [method, path]) => {
    const pathItem = items[path] ?? {};
    const methodKey = method.toLowerCase() as Lowercase<HttpMethod>;
    pathItem[methodKey] = buildOperation(method, path);
    items[path] = pathItem;
    return items;
  },
  {},
);

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "OpenTabletop Engine API",
    version: "0.3.0",
    description:
      "Public v1 REST contract seed for the OpenTabletop Engine runtime. This document defines the shared compatibility, auth, error, idempotency, pagination, and rate-limit policy while route-specific request and response schemas continue to be hardened toward v1.",
  },
  servers: [
    {
      url: "/",
      description: "API origin; v1 paths include the /api/v1 prefix",
    },
  ],
  security: [
    {
      BearerAuth: [],
    },
    {
      SessionCookie: [],
    },
  ],
  tags: [
    {
      name: "auth",
      description:
        "Authentication, sessions, first-run owner bootstrap, and enterprise auth setup.",
    },
    {
      name: "campaigns",
      description:
        "Campaign, scene, asset, actor, journal, chat, dice, combat, import, and export APIs.",
    },
    {
      name: "runtime",
      description: "AI, plugin, and rules-system runtime APIs.",
    },
    {
      name: "admin",
      description: "Server-admin operational posture and recovery APIs.",
    },
  ],
  paths,
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: apiContractPolicy.auth.bearerFormat,
      },
      SessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: apiContractPolicy.auth.productionCookieName,
        description:
          "HttpOnly first-party browser session cookie. Loopback development may use the non-host-prefixed otte_session name; hosted deployments use Secure __Host-otte_session.",
      },
    },
    schemas: {
      ...componentSchemas,
    },
  },
  "x-otte-version-policy": apiContractPolicy.versioning,
  "x-otte-auth-policy": apiContractPolicy.auth,
  "x-otte-error-policy": apiContractPolicy.errors,
  "x-otte-idempotency-policy": apiContractPolicy.idempotency,
  "x-otte-pagination-policy": apiContractPolicy.pagination,
  "x-otte-rate-limit-policy": apiContractPolicy.rateLimits,
} as const;

export type * from "./domain-types.js";
export type * from "./event-types.js";
export type * from "./table-rules.js";
export { tableRuleLimit, tableRuleHistoryLimit, tableRuleSounds } from "./table-rules.js";
export type * from "./table-tools.js";
