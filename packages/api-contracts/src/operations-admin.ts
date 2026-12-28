import {
  arrayOf, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse, type OpenApiOperation, optionalJsonRequestBody,
  requiredOperatorIdempotencyKeyParameter, requiredScimIdempotencyKeyParameter, scimIfMatchParameter, scimRetryParameter, schemaRef,
  scimPreconditionResponses, scimVersionedJsonResponse, stringSchema, textResponse,
} from "./openapi-helpers.js";

export const adminOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/admin/users": {
    responses: {
      "200": jsonResponse(
        "Server-admin user roster with redacted auth state and counts",
        arrayOf(schemaRef("AdminUser")),
      ),
    },
  },
  "PATCH /api/v1/admin/users/{userId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminUserPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated server-admin user record",
        schemaRef("AdminUser"),
      ),
    },
  },
  "POST /api/v1/admin/users/{userId}/password-reset": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminUserPasswordResetRequest")),
    responses: {
      "200": jsonResponse(
        "Created password reset token and queued reset email",
        schemaRef("AdminUserPasswordResetResponse"),
      ),
    },
  },
  "POST /api/v1/admin/password-resets/prune": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminPasswordResetPruneRequest")),
    responses: {
      "200": jsonResponse(
        "Password reset pruning dry-run or mutation result",
        schemaRef("AdminPasswordResetPruneResult"),
      ),
    },
  },
  "GET /api/v1/admin/users/{userId}/sessions/revocation-plan": {
    responses: {
      "200": jsonResponse(
        "Prepared the exact current session target set for an all-user revocation",
        schemaRef("AdminUserSessionRevocationPlan"),
      ),
    },
  },
  "DELETE /api/v1/admin/users/{userId}/sessions": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminUserSessionRevokeRequest")),
    responses: {
      "200": jsonResponse(
        "Revoked all sessions for a user",
        schemaRef("AdminSessionRevokeResponse"),
      ),
    },
  },
  "GET /api/v1/admin/sessions": {
    responses: {
      "200": jsonResponse(
        "Server-admin session roster with redacted user details",
        arrayOf(schemaRef("AdminSession")),
      ),
    },
  },
  "POST /api/v1/admin/sessions/prune": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminSessionPruneRequest")),
    responses: {
      "200": jsonResponse(
        "Session pruning dry-run or mutation result",
        schemaRef("AdminSessionPruneResult"),
      ),
    },
  },
  "GET /api/v1/admin/sessions/risk": {
    parameters: [
      {
        name: "staleDays",
        in: "query",
        required: false,
        description:
          "Number of idle days before an active session is considered stale.",
        schema: { type: "integer", minimum: 1, maximum: 365 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Session risk report for stale, expired, disabled-user, and unknown-user sessions",
        schemaRef("AdminSessionRiskReport"),
      ),
    },
  },
  "POST /api/v1/admin/sessions/risk/revoke": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminSessionRiskRevokeRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or revoke result for matching risk sessions",
        schemaRef("AdminSessionRiskRevokeResult"),
      ),
    },
  },
  "DELETE /api/v1/admin/sessions/{sessionId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminSessionRevokeRequest")),
    responses: {
      "200": jsonResponse(
        "Revoked one server-admin selected session",
        schemaRef("OkResponse"),
      ),
    },
  },
  "GET /api/v1/admin/auth/config": {
    responses: {
      "200": jsonResponse(
        "Redacted auth runtime configuration posture",
        schemaRef("AdminAuthRuntimeConfig"),
      ),
    },
  },
  "GET /api/v1/admin/auth/operations": {
    parameters: [
      {
        name: "staleDays",
        in: "query",
        required: false,
        description:
          "Number of idle days before an active session is considered stale in auth operations posture.",
        schema: { type: "integer", minimum: 1, maximum: 365 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Auth operations posture and remediation queue",
        schemaRef("AdminAuthOperations"),
      ),
    },
  },
  "POST /api/v1/admin/auth/test-connection": {
    requestBody: jsonRequestBody(schemaRef("AdminAuthTestConnectionRequest")),
    responses: {
      "200": jsonResponse(
        "Redacted OIDC or SCIM connection test result",
        schemaRef("AdminAuthConnectionTestResult"),
      ),
    },
  },
  "GET /api/v1/admin/email-outbox": {
    responses: {
      "200": jsonResponse(
        "Recent email outbox messages visible to server admins",
        arrayOf(schemaRef("EmailOutboxMessage")),
      ),
    },
  },
  "POST /api/v1/admin/email-outbox/retry-all": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminEmailOutboxRetryAllRequest")),
    responses: {
      "200": jsonResponse(
        "Bulk email outbox retry dry-run or mutation result",
        schemaRef("AdminEmailOutboxRetryAllResult"),
      ),
    },
  },
  "POST /api/v1/admin/email-outbox/{messageId}/retry": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminEmailOutboxRetryRequest")),
    responses: {
      "200": jsonResponse(
        "Retried email outbox message",
        schemaRef("EmailOutboxMessage"),
      ),
    },
  },
  "GET /api/v1/admin/audit-logs": {
    parameters: [
      {
        name: "campaignId",
        in: "query",
        required: false,
        description: "Filter by campaign id.",
        schema: stringSchema,
      },
      {
        name: "actorUserId",
        in: "query",
        required: false,
        description: "Filter by actor user id.",
        schema: stringSchema,
      },
      {
        name: "actorType",
        in: "query",
        required: false,
        description: "Filter by audit actor type.",
        schema: { type: "string", enum: ["user", "ai", "plugin", "system"] },
      },
      {
        name: "action",
        in: "query",
        required: false,
        description: "Filter by exact audit action.",
        schema: stringSchema,
      },
      {
        name: "targetType",
        in: "query",
        required: false,
        description: "Filter by target type.",
        schema: stringSchema,
      },
      {
        name: "targetId",
        in: "query",
        required: false,
        description: "Filter by target id.",
        schema: stringSchema,
      },
      {
        name: "since",
        in: "query",
        required: false,
        description:
          "Return audit entries created at or after this ISO timestamp.",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "until",
        in: "query",
        required: false,
        description:
          "Return audit entries created at or before this ISO timestamp.",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "limit",
        in: "query",
        required: false,
        description: "Maximum audit entries to return.",
        schema: { type: "integer", minimum: 1, maximum: 10000 },
      },
      {
        name: "format",
        in: "query",
        required: false,
        description:
          "Use ndjson for a newline-delimited export; json returns the typed export envelope.",
        schema: { type: "string", enum: ["json", "ndjson"] },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Filtered server-admin audit export envelope for JSON format",
        schemaRef("AdminAuditLogExport"),
      ),
    },
  },
  "GET /api/v1/admin/jobs": {
    parameters: [
      {
        name: "type",
        in: "query",
        required: false,
        description: "Filter by queued job type.",
        schema: {
          type: "string",
          enum: [
            "campaign.export",
            "campaign.import",
            "asset.storage.migrate",
            "asset.storage.cleanup",
            "storage.backup",
            "storage.restoreDrill",
            "ai.memory.extract",
            "ai.session.recap",
            "report.bundle",
          ],
        },
      },
      {
        name: "status",
        in: "query",
        required: false,
        description: "Filter by job status.",
        schema: {
          type: "string",
          enum: ["queued", "running", "succeeded", "failed", "cancelled"],
        },
      },
      {
        name: "limit",
        in: "query",
        required: false,
        description: "Maximum jobs to return.",
        schema: { type: "integer", minimum: 1, maximum: 500 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Recent server-admin job ledger entries with redacted payloads and outputs",
        arrayOf(schemaRef("AdminJob")),
      ),
    },
  },
  "POST /api/v1/admin/jobs": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobCreateRequest")),
    responses: {
      "201": jsonResponse(
        "Created a queued server-admin job ledger entry",
        schemaRef("AdminJob"),
      ),
    },
  },
  "POST /api/v1/admin/jobs/lease": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobLeaseRequest")),
    responses: {
      "200": jsonResponse(
        "Leased the next queued or expired server-admin job",
        schemaRef("AdminJob"),
      ),
      "204": {
        description: "No matching queued or expired job is available to lease",
      },
    },
  },
  "GET /api/v1/admin/jobs/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin job queue, lease, heartbeat, retry, and remediation posture",
        schemaRef("AdminJobOperations"),
      ),
    },
  },
  "GET /api/v1/admin/jobs/metrics": {
    responses: {
      "200": textResponse(
        "Prometheus text exposition for server-admin job queue, lease, heartbeat, retry, and remediation gauges",
      ),
    },
  },
  "POST /api/v1/admin/jobs/alerts": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobAlertRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run, skipped, or delivered job operations alert result",
        schemaRef("AdminJobAlertResult"),
      ),
      "502": jsonResponse(
        "Job operations alert webhook delivery failed",
        schemaRef("AdminJobAlertResult"),
      ),
    },
  },
  "GET /api/v1/admin/jobs/{jobId}": {
    responses: {
      "200": jsonResponse(
        "Server-admin job ledger entry with redacted payload and output",
        schemaRef("AdminJob"),
      ),
    },
  },
  "PATCH /api/v1/admin/jobs/{jobId}": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated server-admin job status, progress, output, error, or log",
        schemaRef("AdminJob"),
      ),
    },
  },
  "POST /api/v1/admin/jobs/{jobId}/heartbeat": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobHeartbeatRequest")),
    responses: {
      "200": jsonResponse(
        "Extended the lease and optionally updated progress or logs for a running job",
        schemaRef("AdminJob"),
      ),
    },
  },
  "POST /api/v1/admin/jobs/{jobId}/retry": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobRetryRequest")),
    responses: {
      "200": jsonResponse(
        "Requeued a failed or cancelled server-admin job",
        schemaRef("AdminJob"),
      ),
    },
  },
  "POST /api/v1/admin/jobs/{jobId}/cancel": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("AdminJobCancelRequest")),
    responses: {
      "200": jsonResponse(
        "Cancelled a queued or running server-admin job",
        schemaRef("AdminJob"),
      ),
    },
  },
  "GET /api/v1/admin/ai/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin AI runtime, safety, evaluation, tool, and proposal operations posture",
        schemaRef("AdminAiOperations"),
      ),
    },
  },
  "GET /api/v1/admin/ai/policy": {
    responses: {
      "200": jsonResponse("Redacted installation AI policy and production readiness", schemaRef("AiInstallationPolicy")),
    },
  },
  "PATCH /api/v1/admin/ai/policy": {
    description: "Records the server admin's AI choices for the whole installation. OTTE_AI_* environment variables that are set still win.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiPolicyUpdateRequest")),
    responses: {
      "200": jsonResponse("Updated installation AI policy", schemaRef("AiInstallationPolicy")),
    },
  },
  "POST /api/v1/admin/ai/sign-in": {
    description: "Starts a sign-in for the AI provider's own account, or reports that it is already signed in. A new sign-in replaces the code from an earlier one.",
    responses: {
      "200": jsonResponse("Already signed in, or the link and code that finish the sign-in", schemaRef("AiSignInStart")),
      "502": jsonResponse("AI provider could not be reached", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/admin/ai/proposals/stale/reject": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(
      schemaRef("AdminAiStaleProposalRejectRequest"),
    ),
    responses: {
      "200": jsonResponse(
        "Dry-run or reject stale pending or approved AI proposals",
        schemaRef("AdminAiStaleProposalRejectResult"),
      ),
    },
  },
  "POST /api/v1/admin/ai/threads/stale/fail": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminAiStaleThreadFailRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or fail stale running AI threads",
        schemaRef("AdminAiStaleThreadFailResult"),
      ),
    },
  },
  "POST /api/v1/admin/ai/tool-calls/stale/fail": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminAiStaleToolCallFailRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or fail stale started AI tool calls",
        schemaRef("AdminAiStaleToolCallFailResult"),
      ),
    },
  },
  "POST /api/v1/admin/ai/tool-calls/retry": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AdminAiToolCallRetryRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or replay retryable failed AI tool calls through the proposal-safe tool executor",
        schemaRef("AdminAiToolCallRetryResult"),
      ),
    },
  },
  "GET /api/v1/admin/ai/evaluations": {
    parameters: [
      {
        name: "campaignId",
        in: "query",
        required: false,
        description: "Filter evaluations by campaign id.",
        schema: stringSchema,
      },
      {
        name: "status",
        in: "query",
        required: false,
        description: "Filter by evaluation status.",
        schema: { type: "string", enum: ["passed", "failed"] },
      },
      {
        name: "limit",
        in: "query",
        required: false,
        description: "Maximum evaluations to export.",
        schema: { type: "integer", minimum: 1, maximum: 500 },
      },
      {
        name: "format",
        in: "query",
        required: false,
        description:
          "Use ndjson for a newline-delimited export; json returns the typed export envelope.",
        schema: { type: "string", enum: ["json", "ndjson"] },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Filtered AI evaluation export envelope for JSON format",
        schemaRef("AdminAiEvaluationExport"),
      ),
    },
  },
  "GET /api/v1/admin/plugins/reviews": {
    responses: {
      "200": jsonResponse(
        "Marketplace plugin review snapshot",
        schemaRef("AdminPluginReviewSnapshot"),
      ),
    },
  },
  "PATCH /api/v1/admin/plugins/reviews/{reviewKey}": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminPluginReviewPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated marketplace plugin review state",
        schemaRef("AdminPluginReviewInfo"),
      ),
      "400": jsonResponse("Missing retry identity or exact review revision", schemaRef("ErrorResponse")),
      "409": jsonResponse("Plugin review revision is stale", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/admin/plugins/registry/sync": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminPluginRegistrySyncRequest")),
    responses: {
      "200": jsonResponse(
        "Synchronized configured plugin registries",
        schemaRef("AdminPluginRegistrySyncResponse"),
      ),
      "400": jsonResponse("Missing retry identity or registry generation", schemaRef("ErrorResponse")),
      "409": jsonResponse("Plugin registry generation is stale", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/admin/plugins/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin plugin operations posture and remediation queue",
        schemaRef("AdminPluginOperations"),
      ),
    },
  },
  "GET /api/v1/admin/systems/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin rules-system operations posture and remediation queue",
        schemaRef("AdminSystemOperations"),
      ),
    },
  },
  "GET /api/v1/admin/rendering/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin rendering diagnostics, authoring operations, and remediation queue",
        schemaRef("AdminRenderingOperations"),
      ),
    },
  },
  "GET /api/v1/admin/scim/group-role-mappings": {
    responses: {
      "200": jsonResponse(
        "SCIM group-to-campaign role mappings with matched group snapshots",
        arrayOf(schemaRef("AdminScimGroupRoleMapping")),
      ),
    },
  },
  "GET /api/v1/admin/scim/group-role-mappings/preview": {
    parameters: [
      { name: "campaignId", in: "query", required: true, schema: idSchema },
      { name: "role", in: "query", required: true, schema: { type: "string", enum: ["gm", "assistant_gm", "player", "observer"] } },
      { name: "groupId", in: "query", required: false, schema: idSchema },
      { name: "groupExternalId", in: "query", required: false, schema: stringSchema },
      { name: "groupDisplayName", in: "query", required: false, schema: stringSchema },
    ],
    responses: {
      "200": jsonResponse("Prepared SCIM group and affected campaign membership target set", schemaRef("AdminScimGroupRoleMappingPreview")),
    },
  },
  "POST /api/v1/admin/scim/group-role-mappings": {
    parameters: [requiredScimIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminScimGroupRoleMappingInput")),
    responses: {
      "200": jsonResponse(
        "Created SCIM group role mapping and membership sync summary",
        schemaRef("AdminScimGroupRoleMappingCreateResponse"),
      ),
      "201": jsonResponse(
        "Created SCIM group role mapping and membership sync summary",
        schemaRef("AdminScimGroupRoleMappingCreateResponse"),
      ),
    },
  },
  "DELETE /api/v1/admin/scim/group-role-mappings/{mappingId}": {
    parameters: [requiredScimIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminScimGroupRoleMappingDeleteRequest")),
    responses: {
      "200": jsonResponse(
        "Deleted SCIM group role mapping cleanup summary",
        schemaRef("AdminScimGroupRoleMappingDeleteResponse"),
      ),
    },
  },
  "GET /api/v1/scim/v2/ServiceProviderConfig": {
    responses: {
      "200": jsonResponse(
        "SCIM v2 service provider capability document",
        schemaRef("ScimServiceProviderConfig"),
      ),
    },
  },
  "GET /api/v1/scim/v2/Users": {
    parameters: [
      { name: "filter", in: "query", description: "String and boolean comparisons joined by and.", schema: { type: "string", maxLength: 2048 } },
      {
        name: "startIndex",
        in: "query",
        required: false,
        description: "SCIM 1-based result offset.",
        schema: { type: "integer", minimum: 1 },
      },
      {
        name: "count",
        in: "query",
        required: false,
        description: "SCIM page size, capped at 200.",
        schema: { type: "integer", minimum: 0, maximum: 200 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "SCIM user list response",
        schemaRef("ScimUserListResponse"),
      ),
    },
  },
  "POST /api/v1/scim/v2/Users": {
    parameters: [scimRetryParameter],
    requestBody: jsonRequestBody(schemaRef("ScimUserInput")),
    responses: {
      "200": scimVersionedJsonResponse("Created SCIM user resource", schemaRef("ScimUser")),
      "201": scimVersionedJsonResponse("Created SCIM user resource", schemaRef("ScimUser")),
    },
  },
  "GET /api/v1/scim/v2/Users/{userId}": {
    responses: {
      "200": scimVersionedJsonResponse("SCIM user resource", schemaRef("ScimUser")),
    },
  },
  "PUT /api/v1/scim/v2/Users/{userId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    requestBody: jsonRequestBody(schemaRef("ScimUserInput")),
    responses: {
      "200": scimVersionedJsonResponse("Replaced SCIM user resource", schemaRef("ScimUser")),
      ...scimPreconditionResponses,
    },
  },
  "PATCH /api/v1/scim/v2/Users/{userId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    requestBody: jsonRequestBody(schemaRef("ScimPatchRequest")),
    responses: {
      "200": scimVersionedJsonResponse("Patched SCIM user resource", schemaRef("ScimUser")),
      ...scimPreconditionResponses,
    },
  },
  "DELETE /api/v1/scim/v2/Users/{userId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    responses: {
      "204": {
        description: "SCIM user deactivated and active sessions revoked",
      },
      ...scimPreconditionResponses,
    },
  },
  "GET /api/v1/scim/v2/Groups": {
    parameters: [
      { name: "filter", in: "query", description: "String and boolean comparisons joined by and.", schema: { type: "string", maxLength: 2048 } },
      {
        name: "startIndex",
        in: "query",
        required: false,
        description: "SCIM 1-based result offset.",
        schema: { type: "integer", minimum: 1 },
      },
      {
        name: "count",
        in: "query",
        required: false,
        description: "SCIM page size, capped at 200.",
        schema: { type: "integer", minimum: 0, maximum: 200 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "SCIM group list response",
        schemaRef("ScimGroupListResponse"),
      ),
    },
  },
  "POST /api/v1/scim/v2/Groups": {
    parameters: [scimRetryParameter],
    requestBody: jsonRequestBody(schemaRef("ScimGroupInput")),
    responses: {
      "200": scimVersionedJsonResponse(
        "Created SCIM group resource",
        schemaRef("ScimGroup"),
      ),
      "201": scimVersionedJsonResponse(
        "Created SCIM group resource",
        schemaRef("ScimGroup"),
      ),
    },
  },
  "GET /api/v1/scim/v2/Groups/{groupId}": {
    responses: {
      "200": scimVersionedJsonResponse("SCIM group resource", schemaRef("ScimGroup")),
    },
  },
  "PUT /api/v1/scim/v2/Groups/{groupId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    requestBody: jsonRequestBody(schemaRef("ScimGroupInput")),
    responses: {
      "200": scimVersionedJsonResponse(
        "Replaced SCIM group resource",
        schemaRef("ScimGroup"),
      ),
      ...scimPreconditionResponses,
    },
  },
  "PATCH /api/v1/scim/v2/Groups/{groupId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    requestBody: jsonRequestBody(schemaRef("ScimPatchRequest")),
    responses: {
      "200": scimVersionedJsonResponse(
        "Patched SCIM group resource and synchronized mapped memberships",
        schemaRef("ScimGroup"),
      ),
      ...scimPreconditionResponses,
    },
  },
  "DELETE /api/v1/scim/v2/Groups/{groupId}": {
    parameters: [scimRetryParameter, scimIfMatchParameter],
    responses: {
      "204": {
        description: "SCIM group deleted and mapped memberships cleaned up",
      },
      ...scimPreconditionResponses,
    },
  },
  "GET /api/v1/admin/storage/operations": {
    responses: {
      "200": jsonResponse(
        "Server-admin storage posture, backup state, and restore readiness",
        schemaRef("AdminStorageOperations"),
      ),
    },
  },
  "GET /api/v1/admin/operations/metrics": {
    responses: {
      "200": jsonResponse(
        "Bounded privacy-safe HTTP, conflict, realtime, persistence, and recovery metrics",
        schemaRef("AdminOperationsMetrics"),
      ),
    },
  },
  "GET /api/v1/admin/retention/operations": {
    responses: {
      "200": jsonResponse("Preservation-first operational retention diagnostics", schemaRef("OperationalRetentionDiagnostics")),
    },
  },
  "POST /api/v1/admin/retention/prune": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("OperationalRetentionRequest")),
    responses: {
      "200": jsonResponse("Exact dry-run plan or bounded audited operational retention result", schemaRef("OperationalRetentionPlan")),
      "409": jsonResponse("The eligible target set changed after preview", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/admin/storage/backup": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("StorageBackupRequest")),
    responses: {
      "200": jsonResponse(
        "Created paired SQLite and app-managed asset recovery point",
        schemaRef("StorageBackupResult"),
      ),
    },
  },
  "POST /api/v1/admin/storage/restore-drill": {
    requestBody: optionalJsonRequestBody(schemaRef("StorageRestoreDrillRequest")),
    responses: {
      "200": jsonResponse(
        "Restore drill passed against a copied SQLite backup",
        schemaRef("StorageRestoreDrillResult"),
      ),
      "409": jsonResponse(
        "Restore drill failed against the requested or latest SQLite backup",
        schemaRef("StorageRestoreDrillResult"),
      ),
    },
  },
  "POST /api/v1/admin/storage/restore": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("StorageRestoreRequest")),
    responses: {
      "200": jsonResponse(
        "Restored the live SQLite store and app-managed assets from a confirmed paired recovery point",
        schemaRef("StorageRestoreResult"),
      ),
      "409": jsonResponse(
        "Paired destructive restore failed before mutation or was automatically rolled back",
        schemaRef("StorageRestoreResult"),
      ),
      "500": jsonResponse(
        "Paired restore failed and automatic rollback could not be completed",
        schemaRef("StorageRestoreResult"),
      ),
    },
  },
  "GET /api/v1/admin/assets/storage": {
    responses: {
      "200": jsonResponse(
        "Server-admin global asset storage runtime and operations posture",
        schemaRef("AdminAssetStorageInfo"),
      ),
    },
  },
  "GET /api/v1/admin/assets/integrity": {
    parameters: [
      {
        name: "campaignId",
        in: "query",
        required: false,
        description: "Filter integrity audit to one campaign.",
        schema: stringSchema,
      },
      {
        name: "includeDeleted",
        in: "query",
        required: false,
        description: "Include deleted asset rows in the audit.",
        schema: { type: "boolean" },
      },
      {
        name: "includeExpired",
        in: "query",
        required: false,
        description: "Include expired asset rows in the audit.",
        schema: { type: "boolean" },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Asset byte integrity audit and remediation queue",
        schemaRef("AdminAssetIntegrityReport"),
      ),
    },
  },
  "POST /api/v1/admin/assets/integrity/quarantine": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminAssetOperationRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or archive assets with integrity failures",
        schemaRef("AdminAssetOperationResult"),
      ),
      "400": jsonResponse(
        "The request is malformed or execution lacks a prepared target set",
        schemaRef("ErrorResponse"),
      ),
      "409": jsonResponse(
        "Asset revisions or integrity evidence changed after preparation",
        schemaRef("AdminAssetTargetSetConflictResponse"),
      ),
    },
  },
  "POST /api/v1/admin/assets/migrate": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminAssetOperationRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or migrate stored asset bytes to the active provider",
        schemaRef("AdminAssetOperationResult"),
      ),
      "400": jsonResponse(
        "The request is malformed or execution lacks a prepared target set",
        schemaRef("ErrorResponse"),
      ),
      "409": jsonResponse(
        "Asset revisions or migration inputs changed after preparation",
        schemaRef("AdminAssetTargetSetConflictResponse"),
      ),
    },
  },
  "POST /api/v1/admin/assets/cleanup": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminAssetOperationRequest")),
    responses: {
      "200": jsonResponse(
        "Dry-run or delete stored bytes for deleted or expired assets",
        schemaRef("AdminAssetOperationResult"),
      ),
      "400": jsonResponse(
        "The request is malformed or execution lacks a prepared target set",
        schemaRef("ErrorResponse"),
      ),
      "409": jsonResponse(
        "Asset revisions or cleanup eligibility changed after preparation",
        schemaRef("AdminAssetTargetSetConflictResponse"),
      ),
    },
  },
  "POST /api/v1/admin/assets/{assetId}/purge-cache": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("AdminAssetCdnPurgeRequest")),
    responses: {
      "200": jsonResponse(
        "Requested CDN cache purge for one asset",
        schemaRef("AdminAssetCdnPurgeResult"),
      ),
      "400": jsonResponse("Invalid purge input or unconfigured CDN purge", {
        anyOf: [
          schemaRef("ErrorResponse"),
          schemaRef("AdminAssetCdnPurgeResult"),
        ],
      }),
      "404": jsonResponse("Asset not found", schemaRef("ErrorResponse")),
      "409": jsonResponse(
        "The asset revision changed after it was loaded",
        schemaRef("ErrorResponse"),
      ),
      "502": jsonResponse(
        "The downstream CDN purge delivery failed",
        schemaRef("AdminAssetCdnPurgeResult"),
      ),
    },
  }
};
