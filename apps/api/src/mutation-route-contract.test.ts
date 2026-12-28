import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openApiSpec } from "@open-tabletop/api-contracts";
import { nonAiRoutes, routeSources, type DeclaredRoute } from "./fixtures/route-inventory.js";

type MutationMethod = "POST" | "PUT" | "PATCH" | "DELETE";

type SourceRoute = DeclaredRoute & { method: MutationMethod };

interface CentralGuardDescriptor {
  methods: Set<MutationMethod>;
  pattern: RegExp;
}

interface ExemptionRule {
  pattern: RegExp;
  reason: string;
}

// SCIM v2 (S) supports retry keys and exact validators when supplied by the IdP.
type OperatorGuarantee = "K" | "R" | "P" | "X" | "S";

interface OperatorMutationContract {
  method: MutationMethod;
  path: string;
  guarantees: readonly OperatorGuarantee[];
}

const sourceDirectory = new URL("./", import.meta.url);
const aggregateSource = readdirSync(sourceDirectory)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => readFileSync(new URL(name, sourceDirectory), "utf8")).join("\n");

const EXEMPTIONS: readonly ExemptionRule[] = [
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/presentations$/, reason: "connection-local presentation with no saved campaign mutation or replay" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/library-copy\/preview$/, reason: "local review of authorized records with no persistence or replay" },
  { pattern: /^\/api\/v1\/mcp$/, reason: "MCP transport; invoked domain tools own their mutation contracts" },
  { pattern: /^\/api\/v1\/auth\//, reason: "caller identity/session lifecycle, not campaign shared state" },
  { pattern: /^\/api\/v1\/notifications\/push(?:\/|$)/, reason: "caller's own browser address, replaced or removed by its stable ID; not campaign shared state" },
  { pattern: /^\/api\/v1\/organization\/session$/, reason: "caller-local active-workspace selection" },
  { pattern: /^\/api\/v1\/admin\/auth\/test-connection$/, reason: "read-only external identity connectivity probe with append-only audit" },
  { pattern: /^\/api\/v1\/admin\/storage\/restore-drill$/, reason: "read-only copied-backup verification drill with append-only audit" },
  { pattern: /^\/api\/v1\/scenes\/:[^/]+\/path-measurement$/, reason: "pure path calculation" },
  { pattern: /^\/api\/v1\/assets\/:[^/]+\/delivery-url$/, reason: "derived signed-delivery response; no campaign record mutation" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/assets\/delivery-urls$/, reason: "derived signed links for readable campaign assets" },
  { pattern: /^\/api\/v1\/handouts\/:[^/]+\/read$/, reason: "per-user acknowledgement implemented as a naturally repeatable set insertion" },
  { pattern: /^\/api\/v1\/combats\/:[^/]+\/effects\/preview$/, reason: "non-mutating effect preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/spell-helper\/preview$/, reason: "non-mutating spell preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/dnd\/custom-content\/(?:characters\/)?preview$/, reason: "non-mutating custom-content validation preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/dnd\/monster-templates\/preview$/, reason: "non-mutating monster-template validation preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/dnd\/monster-variants\/preview$/, reason: "non-mutating immutable-base variant preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/controlled-creatures\/preview$/, reason: "non-mutating controlled-creature preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/characters\/preview$/, reason: "non-mutating guided character preview" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/characters\/import\/preview$/, reason: "non-mutating character file validation" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/actors\/:[^/]+\/spell-preparation\/preview$/, reason: "non-mutating spell-preparation preview stored only in the idempotency ledger" },
  { pattern: /^\/api\/v1\/scenes\/:[^/]+\/ai-edits\/apply-to-target$/, reason: "explicit AI behavior boundary; leave existing execution behavior unchanged" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/content-imports\/pdf\/ai$/, reason: "explicit AI behavior boundary" },
  { pattern: /^\/api\/v1\/campaigns\/:[^/]+\/proposals$/, reason: "shared proposal route serves the existing AI execution/review contract" },
  { pattern: /^\/api\/v1\/proposals\/:[^/]+\/(?:approve|reject|apply|revert)$/, reason: "shared proposal lifecycle serves the existing AI execution/review contract" },
];

// Operator mutations use a different concurrency vocabulary than campaign
// records. Keep every route explicit so an admin/external-authority namespace
// can never become a blanket exemption from retry, revision, prepared-target,
// or outbound-delivery guarantees.
const OPERATOR_MUTATION_CONTRACTS: readonly OperatorMutationContract[] = [
  { method: "PATCH", path: "/api/v1/admin/users/:userId", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/admin/users/:userId/password-reset", guarantees: ["K", "R", "X"] },
  { method: "POST", path: "/api/v1/admin/password-resets/prune", guarantees: ["K", "P"] },
  { method: "DELETE", path: "/api/v1/admin/users/:userId/sessions", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/sessions/risk/revoke", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/sessions/prune", guarantees: ["K", "P"] },
  { method: "DELETE", path: "/api/v1/admin/sessions/:sessionId", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/admin/email-outbox/retry-all", guarantees: ["K", "P", "X"] },
  { method: "POST", path: "/api/v1/admin/email-outbox/:messageId/retry", guarantees: ["K", "R", "X"] },

  { method: "POST", path: "/api/v1/admin/retention/prune", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/storage/backup", guarantees: ["K"] },
  { method: "POST", path: "/api/v1/admin/storage/restore", guarantees: ["K", "R"] },

  { method: "POST", path: "/api/v1/admin/jobs", guarantees: ["K"] },
  { method: "POST", path: "/api/v1/admin/jobs/lease", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/jobs/alerts", guarantees: ["K", "X"] },
  { method: "PATCH", path: "/api/v1/admin/jobs/:jobId", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/admin/jobs/:jobId/heartbeat", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/admin/jobs/:jobId/retry", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/admin/jobs/:jobId/cancel", guarantees: ["K", "R"] },

  { method: "POST", path: "/api/v1/admin/plugins/registry/sync", guarantees: ["K", "R"] },
  { method: "PATCH", path: "/api/v1/admin/plugins/reviews/:reviewKey", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/plugins/install", guarantees: ["K"] },
  { method: "POST", path: "/api/v1/plugins/registry/sync", guarantees: ["K", "R"] },
  { method: "POST", path: "/api/v1/systems/install", guarantees: ["K"] },

  { method: "POST", path: "/api/v1/admin/scim/group-role-mappings", guarantees: ["K", "P"] },
  { method: "DELETE", path: "/api/v1/admin/scim/group-role-mappings/:mappingId", guarantees: ["K", "R", "P"] },
  { method: "POST", path: "/api/v1/scim/v2/Users", guarantees: ["S"] },
  { method: "PUT", path: "/api/v1/scim/v2/Users/:userId", guarantees: ["S"] },
  { method: "PATCH", path: "/api/v1/scim/v2/Users/:userId", guarantees: ["S"] },
  { method: "DELETE", path: "/api/v1/scim/v2/Users/:userId", guarantees: ["S"] },
  { method: "POST", path: "/api/v1/scim/v2/Groups", guarantees: ["S"] },
  { method: "PUT", path: "/api/v1/scim/v2/Groups/:groupId", guarantees: ["S"] },
  { method: "PATCH", path: "/api/v1/scim/v2/Groups/:groupId", guarantees: ["S"] },
  { method: "DELETE", path: "/api/v1/scim/v2/Groups/:groupId", guarantees: ["S"] },

  { method: "POST", path: "/api/v1/admin/assets/integrity/quarantine", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/assets/migrate", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/assets/cleanup", guarantees: ["K", "P"] },
  { method: "POST", path: "/api/v1/admin/assets/:assetId/purge-cache", guarantees: ["K", "R", "X"] },
] as const;

const OPERATOR_PROBE_KEYS = new Set([
  "POST /api/v1/admin/auth/test-connection",
  "POST /api/v1/admin/storage/restore-drill",
]);

// These writes create an independent record and do not overwrite a mutable
// source record. They still require an idempotency key so a transport retry
// cannot create a duplicate. Routes that derive from or update existing state
// are deliberately absent and therefore require both key and exact revision.
const APPEND_ONLY_IDEMPOTENCY_RULES: readonly RegExp[] = [
  /^POST \/api\/v1\/campaigns\/:[^/]+\/party-roll-requests$/,
  /^POST \/api\/v1\/organizations$/,
  /^POST \/api\/v1\/campaigns$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/invites$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/sessions$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/assets$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/actors\/:[^/]+\/transfers$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/journal$/,
  /^POST \/api\/v1\/dice\/roll$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/dice-macros$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/rollable-tables(?:\/:[^/]+\/draw)?$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/card-decks$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/audio$/,
  /^POST \/api\/v1\/chat\/messages$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/content-imports\/preview$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/systems\/:[^/]+\/(?:characters|monsters|characters\/import)$/,
  /^POST \/api\/v1\/campaigns\/:[^/]+\/plugins\/:[^/]+\/chat-command$/,
];

const SPECIALIZED_ROUTE_EVIDENCE: ReadonlyArray<{ pattern: RegExp; helper?: string; onRequest?: readonly string[]; evidence: readonly string[] }> = [
  {
    pattern: /^POST \/api\/v1\/campaigns\/:campaignId\/tokens\/:tokenId\/detection$/,
    evidence: ["idempotency-key", "resolve(request, reply)", "review.revision !== command.revision", "nextRevisionTimestamp"]
  },
  {
    pattern: /^POST \/api\/v1\/campaigns\/:[^/]+\/party-roll-requests\/:[^/]+\/actors\/:[^/]+\/roll$/,
    evidence: ["currentPlayerCharacter", "if (row.result) return", "row.result =", "changed(entry)"]
  },
  {
    pattern: /^POST \/api\/v1\/campaigns\/:[^/]+\/character-transfers\/:[^/]+\/(?:accept|decline|cancel)$/,
    helper: "resolveCharacterTransferRequest",
    evidence: ["idempotency-key", "requireExpectedRevision"]
  },
  {
    // One helper checks the seat and the key, and each handler compares the book's or the campaign's revision.
    pattern: /^(?:POST|PATCH|DELETE) \/api\/v1\/campaigns\/:campaignId\/dnd\/rulebooks(?:\/|$)/,
    helper: "bookEditor",
    evidence: ["requireContentEditor", "idempotency-key", "requireExpectedRevision", "sameCampaign", "sameBook"]
  },
  {
    // The AI changes a reading many times a minute, so pausing or removing one looks at its status instead of a revision.
    // Saving it changes the campaign, and that compares the campaign's revision.
    pattern: /^(?:POST|DELETE) \/api\/v1\/campaigns\/:campaignId\/dnd\/book-readings(?:\/|$)/,
    helper: "readingEditor",
    evidence: ["requireContentEditor", "canReadBooks", "idempotency-key", "requireExpectedRevision"]
  },
  {
    // A copy belongs to one GM and touches no campaign. Its seat and key check is the one that readings use.
    pattern: /^(?:POST|DELETE) \/api\/v1\/campaigns\/:campaignId\/dnd\/beyond-copy(?:\/|$)/,
    evidence: ["readingEditor(request, reply)"]
  },
  {
    // A picture touches nothing the rules use, so damage taken meanwhile never blocks it. The last picture wins.
    pattern: /^(?:POST|PUT) \/api\/v1\/actors\/:actorId\/art$/,
    helper: "artist",
    evidence: ["canUpdateActorForUser", "idempotency-key"]
  },
  {
    // A hit or a condition never makes ending a turn stale. Only a different turn does.
    pattern: /^POST \/api\/v1\/combats\/:combatId\/end-turn$/,
    evidence: ["idempotency-key", "expectedCombatantId", "current?.id !== expected"]
  },
  {
    // Sets one switch to a given position, so whoever speaks last is right.
    pattern: /^POST \/api\/v1\/combats\/:combatId\/monster-pilot$/,
    evidence: ["idempotency-key", "enabled !== \"boolean\""]
  },
  {
    pattern: /^POST \/api\/v1\/import\/campaign$/,
    evidence: ["idempotency-key", "findArchiveConflicts", "reject_conflicts", "skip_conflicts"]
  },
  {
    // The key is checked before the upload is parsed, in this route's onRequest hook.
    pattern: /^POST \/api\/v1\/import\/campaign\/stream$/,
    evidence: ["requireExpectedRevision", "findArchiveConflicts", "reject_conflicts", "skip_conflicts"],
    onRequest: [
      'const route = request.routeOptions.url;',
      'if (request.method !== "POST" || !route) return;',
      'const stream = route === "/api/v1/import/campaign/stream";',
      'if (!stream) return;',
      'if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest',
    ],
  }
];

function extractCentralGuardDescriptors(source: string): CentralGuardDescriptor[] {
  const block = source.match(/const sharedMutationRevisionDescriptors:[\s\S]+?= \[([\s\S]+?)\] as const;/)?.[1];
  if (!block) return [];
  const descriptors: CentralGuardDescriptor[] = [];
  const linePattern = /^\s*\{ methods: new Set\(\[([^\]]+)\]\), pattern: \/(.*)\/, collection:/gm;
  for (const match of block.matchAll(linePattern)) {
    const methods = new Set(
      [...match[1]!.matchAll(/"(POST|PUT|PATCH|DELETE)"/g)].map((method) => method[1] as MutationMethod)
    );
    descriptors.push({ methods, pattern: new RegExp(match[2]!) });
  }
  return descriptors;
}

function exemptionFor(route: SourceRoute): ExemptionRule | undefined {
  return EXEMPTIONS.find((rule) => rule.pattern.test(route.path));
}

function routeKey(route: Pick<SourceRoute, "method" | "path">): string {
  return `${route.method} ${route.path}`;
}

function operatorContractFor(route: SourceRoute): OperatorMutationContract | undefined {
  return OPERATOR_MUTATION_CONTRACTS.find((contract) => contract.method === route.method && contract.path === route.path);
}

function operatorNamespaceRoute(route: SourceRoute): boolean {
  return /^\/api\/v1\/admin\/(?:users|password-resets|sessions|auth|email-outbox|retention|storage|jobs|plugins|scim|assets)(?:\/|$)/.test(route.path)
    || /^\/api\/v1\/scim\/v2\/(?:Users|Groups)(?:\/|$)/.test(route.path)
    || route.path === "/api/v1/plugins/install"
    || route.path === "/api/v1/plugins/registry/sync"
    || route.path === "/api/v1/systems/install";
}

function operatorRuntimeEvidence(route: SourceRoute, guarantee: OperatorGuarantee): boolean {
  switch (guarantee) {
    case "S":
      return route.path.startsWith("/api/v1/scim/v2/") &&
        route.handlerSource.includes("requireScimBearer(") &&
        aggregateSource.includes("scimIdempotencyIdentityFromHeaders(headers)") &&
        aggregateSource.includes("scimIdempotencyRequestRepresentation(routePath,") &&
        (route.method === "POST" || route.handlerSource.includes("checkScimValidator("));
    case "K":
      return /idempotency-key|Idempotency-Key|requireIdempotencyKey/.test(route.handlerSource);
    case "R":
      return /expectedUpdatedAt|expectedStateRevision|expectedRegistryRevision|leaseRevision|if-match|If-Match|assertPlugin(?:Registry|Review)Revision|updateAdminUser|issueAdminPasswordReset/.test(route.handlerSource);
    case "P":
      return /targetSetHash|preparedTargetSetHash|expectedTargetSetHash|leaseRequestId|preparedAssetOptions|prunePasswordResetTokensForAdmin|revokeUserSessions|revokeRiskSessions|pruneSessionsForAdmin|retryEmailOutboxMessages/.test(route.handlerSource);
    case "X":
      return /deliveryId|issueAdminPasswordReset|retryEmailOutboxMessage|deliverJobAlert|purgeAssetCdnCache/.test(route.handlerSource);
  }
}

function centralGuardCovers(route: SourceRoute, descriptors: readonly CentralGuardDescriptor[]): boolean {
  return descriptors.some((descriptor) => descriptor.methods.has(route.method) && descriptor.pattern.test(route.path));
}

function appendOnlyRoute(route: SourceRoute): boolean {
  const key = `${route.method} ${route.path}`;
  return APPEND_ONLY_IDEMPOTENCY_RULES.some((pattern) => pattern.test(key));
}

function specializedRouteGuards(route: SourceRoute, source: string): boolean {
  const key = `${route.method} ${route.path}`;
  const rule = SPECIALIZED_ROUTE_EVIDENCE.find((candidate) => candidate.pattern.test(key));
  if (!rule) return false;
  const preconditions = rule.onRequest;
  if (preconditions) {
    // Require the route selection and guard in order in one pre-parse hook.
    // An unrelated upload or a later handler checking the key is insufficient.
    const hooks = source.match(/app\.addHook\("onRequest",[\s\S]*?\n  \}\);/g) ?? [];
    if (!hooks.some((hook) => {
      let cursor = 0;
      return preconditions.every((part) => {
        const at = hook.indexOf(part, cursor);
        if (at < 0) return false;
        cursor = at + part.length;
        return true;
      });
    })) return false;
  }
  if (!rule.helper) return rule.evidence.every((token) => route.handlerSource.includes(token));
  if (!route.handlerSource.includes(rule.helper)) return false;
  const helperStart = source.indexOf(`function ${rule.helper}`);
  if (helperStart < 0) return false;
  const helperSource = source.slice(helperStart, helperStart + 12_000);
  return rule.evidence.every((token) => helperSource.includes(token));
}

function directGuardEvidence(route: SourceRoute): { idempotency: boolean; revision: boolean } {
  return {
    idempotency: /idempotency-key|Idempotency-Key|requireConsequentialMutation/.test(route.handlerSource),
    revision: /expectedUpdatedAt|requireExpectedRevision|requiredRevisions|expectedActorUpdatedAt|expectedItemUpdatedAt|expectedCombatUpdatedAt|preparedPreviewKey|prepareTokenMoveBatchCommand/.test(route.handlerSource)
  };
}

describe("non-AI mutation route contract", () => {
  const routes = nonAiRoutes.filter((route): route is SourceRoute => route.method !== "GET");
  const centralDescriptors = extractCentralGuardDescriptors(readFileSync(new URL("./request-durability.ts", import.meta.url), "utf8"));

  it("keeps the current mutation inventory explicit and classified", () => {
    expect(routes).toHaveLength(325);
    for (const { name, mutations } of routeSources) {
      expect(routes.filter((route) => route.sourceName === name), name).toHaveLength(mutations);
    }
    expect(centralDescriptors.length).toBeGreaterThan(0);
    const duplicates = routes
      .map((route) => `${route.method} ${route.path}`)
      .filter((key, index, keys) => keys.indexOf(key) !== index);
    expect(duplicates).toEqual([]);

    const unclassified = routes
      .filter((route) => !exemptionFor(route) && !route.path.startsWith("/api/v1/"))
      .map((route) => `${route.method} ${route.path}`);
    expect(unclassified).toEqual([]);
  });

  it("requires every durable shared mutation to have the right retry and conflict contract", () => {
    const gaps: string[] = [];
    for (const route of routes) {
      if (operatorContractFor(route) || OPERATOR_PROBE_KEYS.has(routeKey(route))) continue;
      if (exemptionFor(route)) continue;
      if (centralGuardCovers(route, centralDescriptors) || specializedRouteGuards(route, aggregateSource)) continue;
      const evidence = directGuardEvidence(route);
      if (!evidence.idempotency) {
        gaps.push(`${route.method} ${route.path}: missing mandatory Idempotency-Key`);
        continue;
      }
      if (!appendOnlyRoute(route) && !evidence.revision) {
        gaps.push(`${route.method} ${route.path}: missing exact shared-state revision precondition`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it("keeps every operator and external-authority mutation explicitly classified", () => {
    const actual = routes
      .filter(operatorNamespaceRoute)
      .map(routeKey)
      .sort();
    const expected = [
      ...OPERATOR_MUTATION_CONTRACTS.map((contract) => `${contract.method} ${contract.path}`),
      ...OPERATOR_PROBE_KEYS,
    ].sort();
    expect(actual).toEqual(expected);
  });

  it("requires the declared K/R/P/X/S runtime and OpenAPI guarantees for every operator mutation", () => {
    const gaps: string[] = [];
    const paths = openApiSpec.paths as Record<string, Record<string, OpenApiOperation | undefined>>;
    for (const contract of OPERATOR_MUTATION_CONTRACTS) {
      const route = routes.find((candidate) => candidate.method === contract.method && candidate.path === contract.path);
      const key = `${contract.method} ${contract.path}`;
      if (!route) {
        gaps.push(`${key}: route missing from audited sources`);
        continue;
      }
      const openApiPath = contract.path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
      const operation = paths[openApiPath]?.[contract.method.toLowerCase()];
      if (!operation) {
        gaps.push(`${key}: missing OpenAPI operation`);
        continue;
      }
      const requestSchema = operation.requestBody?.content?.["application/json"]?.schema;
      const responseSchemas = Object.values(operation.responses ?? {}).flatMap((response) => {
        const schema = response?.content?.["application/json"]?.schema;
        return schema ? [schema] : [];
      });
      for (const guarantee of contract.guarantees) {
        if (!operatorRuntimeEvidence(route, guarantee)) gaps.push(`${key}: runtime source omits ${guarantee} evidence`);
        if (guarantee === "S") {
          const headers = route.method === "POST" ? ["Idempotency-Key"] : ["Idempotency-Key", "If-Match"];
          for (const header of headers) {
            if (!operation.parameters?.some((p) => p.in === "header" && p.name === header && p.required === false)) {
              gaps.push(`${key}: OpenAPI must expose optional ${header} for external SCIM clients`);
            }
          }
        }
        if (guarantee === "K" && !requiredHeader(operation, "Idempotency-Key")) {
          gaps.push(`${key}: OpenAPI omits required Idempotency-Key`);
        }
        if (guarantee === "R") {
          const hasRevisionHeader = requiredHeader(operation, "If-Match");
          const hasRevisionBody = ["expectedUpdatedAt", "expectedStateRevision", "expectedRegistryRevision", "leaseRevision"]
            .some((property) => requestSchema && schemaHasProperty(requestSchema, property));
          if (!hasRevisionHeader && !hasRevisionBody) gaps.push(`${key}: OpenAPI omits exact revision/validator`);
        }
        if (guarantee === "P") {
          const hasPreparedIdentity = ["targetSetHash", "preparedTargetSetHash", "expectedTargetSetHash", "leaseRequestId"]
            .some((property) => requestSchema && schemaHasProperty(requestSchema, property));
          if (!hasPreparedIdentity) gaps.push(`${key}: OpenAPI omits prepared target-set/transition identity`);
        }
        if (guarantee === "X") {
          const hasDeliveryIdentity = [requestSchema, ...responseSchemas]
            .filter((schema): schema is OpenApiSchema => Boolean(schema))
            .some((schema) => schemaHasProperty(schema, "deliveryId") || schemaHasProperty(schema, "batchDeliveryId"));
          if (!hasDeliveryIdentity) gaps.push(`${key}: OpenAPI omits stable external delivery identity`);
        }
      }
    }
    expect(gaps).toEqual([]);
  });

  it("publishes the exact revision precondition required by every centrally guarded route", () => {
    const gaps: string[] = [];
    const paths = openApiSpec.paths as Record<string, Record<string, OpenApiOperation | undefined>>;
    for (const route of routes.filter((candidate) => centralGuardCovers(candidate, centralDescriptors))) {
      const openApiPath = route.path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
      const operation = paths[openApiPath]?.[route.method.toLowerCase()];
      if (!operation) {
        gaps.push(`${route.method} ${route.path}: missing OpenAPI operation`);
        continue;
      }
      const queryRevision = operation.parameters?.some((parameter) =>
        parameter.in === "query" && parameter.name === "expectedUpdatedAt" && parameter.required === true
      );
      const bodySchema = operation.requestBody?.content?.["application/json"]?.schema;
      const bodyRevision = bodySchema ? schemaRequiresProperty(bodySchema, "expectedUpdatedAt") : false;
      if (!queryRevision && !bodyRevision) {
        gaps.push(`${route.method} ${route.path}: OpenAPI omits required expectedUpdatedAt (${bodySchema?.$ref ?? (bodySchema ? "inline" : "no JSON body")})`);
      }
    }
    expect(gaps).toEqual([]);
  });
});

type OpenApiSchema = {
  $ref?: string;
  required?: readonly string[];
  properties?: Record<string, OpenApiSchema>;
  allOf?: readonly OpenApiSchema[];
  oneOf?: readonly OpenApiSchema[];
  anyOf?: readonly OpenApiSchema[];
};

type OpenApiOperation = {
  parameters?: ReadonlyArray<{ name?: string; in?: string; required?: boolean }>;
  requestBody?: { content?: Record<string, { schema?: OpenApiSchema }> };
  responses?: Record<string, { content?: Record<string, { schema?: OpenApiSchema }> }>;
};

function requiredHeader(operation: OpenApiOperation, name: string): boolean {
  return operation.parameters?.some((parameter) => parameter.in === "header" && parameter.name?.toLowerCase() === name.toLowerCase() && parameter.required === true) ?? false;
}

function schemaHasProperty(schema: OpenApiSchema, property: string, seen = new Set<string>()): boolean {
  if (schema.$ref?.startsWith("#/components/schemas/")) {
    if (seen.has(schema.$ref)) return false;
    seen.add(schema.$ref);
    const name = schema.$ref.slice("#/components/schemas/".length);
    const component = (openApiSpec.components.schemas as Record<string, OpenApiSchema>)[name];
    return component ? schemaHasProperty(component, property, seen) : false;
  }
  if (schema.properties?.[property]) return true;
  return [...Object.values(schema.properties ?? {}), ...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]
    .some((candidate) => schemaHasProperty(candidate, property, new Set(seen)));
}

function schemaRequiresProperty(schema: OpenApiSchema, property: string, seen = new Set<string>()): boolean {
  if (schema.$ref?.startsWith("#/components/schemas/")) {
    if (seen.has(schema.$ref)) return false;
    seen.add(schema.$ref);
    const name = schema.$ref.slice("#/components/schemas/".length);
    const component = (openApiSpec.components.schemas as Record<string, OpenApiSchema>)[name];
    return component ? schemaRequiresProperty(component, property, seen) : false;
  }
  if (schema.required?.includes(property) && schema.properties?.[property]) return true;
  return [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])].some((candidate) => schemaRequiresProperty(candidate, property, new Set(seen)));
}
